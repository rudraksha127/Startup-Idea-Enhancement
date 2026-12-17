import { z } from "zod";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../../infrastructure/persistence/sql/executor.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { HttpError } from "../../common/http-error.js";
import { LeadsRepository } from "../../repositories/leads.repository.js";
import { AuditLogsRepository } from "../../repositories/audit-logs.repository.js";
import { normalizeEmail, normalizePhone } from "../leads/normalize.js";
import type { LeadRecord } from "../../infrastructure/persistence/records.js";

/**
 * Outreach with a human in the loop. AgencyOS has no send path: an approved message is sent by the
 * founder from their own mailbox or WhatsApp, then recorded here as Sent. Every state change is a
 * deterministic transition, and every step re-checks the suppression list.
 */
export const MESSAGE_STATUSES = ["Draft", "Pending_Approval", "Approved", "Rejected", "Sent", "Replied"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const CHANNELS = ["Email", "WhatsApp"] as const;
export type Channel = (typeof CHANNELS)[number];

export const REPLY_INTENTS = ["POSITIVE_LEAD", "INFORMATION_REQUEST", "OBJECTION", "NOT_INTERESTED", "OUT_OF_OFFICE"] as const;
const SENTIMENT: Record<(typeof REPLY_INTENTS)[number], "Positive" | "Neutral" | "Negative"> = {
  POSITIVE_LEAD: "Positive",
  INFORMATION_REQUEST: "Neutral",
  OBJECTION: "Neutral",
  NOT_INTERESTED: "Negative",
  OUT_OF_OFFICE: "Neutral",
};

/** Words that mean "stop contacting me". A match always suppresses the sender (no AI involved). */
export const OPT_OUT_PATTERN =
  /\b(unsubscribe|opt[\s-]?out|stop\s+(contacting|messaging|emailing|sending)|remove\s+me|do\s*n[o']?t\s+(contact|message|email)|not\s+interested\s*,?\s*stop|^\s*stop\s*$)\b/im;

const TRANSITIONS: Record<MessageStatus, MessageStatus[]> = {
  Draft: ["Pending_Approval"],
  Pending_Approval: ["Approved", "Rejected", "Draft"],
  Approved: ["Sent", "Draft"],
  Rejected: ["Draft"],
  Sent: ["Replied"],
  Replied: [],
};
export const canMove = (from: MessageStatus, to: MessageStatus) => TRANSITIONS[from]?.includes(to) ?? false;

// ---------------------------------------------------------------- validation
export const createMessageSchema = z
  .object({
    leadId: z.string().trim().min(1, "A lead is required"),
    channel: z.enum(CHANNELS),
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().min(1, "Message text is required").max(5000),
    recipient: z.string().trim().max(254).optional(),
  })
  .strip();

export const editMessageSchema = z
  .object({
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().min(1, "Message text is required").max(5000).optional(),
    recipient: z.string().trim().max(254).optional(),
  })
  .strip();

export const rejectSchema = z.object({ reason: z.string().trim().min(1, "Say why it is rejected").max(500) }).strip();

export const replySchema = z
  .object({
    body: z.string().trim().min(1, "Paste the reply").max(10000),
    intent: z.enum(REPLY_INTENTS),
    optOut: z.boolean().default(false),
  })
  .strip();

export const suppressionSchema = z
  .object({
    value: z.string().trim().min(3, "Enter an email address or phone number").max(254),
    reason: z.string().trim().max(300).default(""),
  })
  .strip();

// ---------------------------------------------------------------- helpers
export interface Actor {
  userId: string;
  role?: string;
}

/** An email or a phone number, normalised the same way as lead dedupe keys. */
export function contactKey(value: string): { kind: "email" | "phone"; value: string } {
  if (value.includes("@")) {
    const email = normalizeEmail(value);
    if (!email || !z.string().email().safeParse(email).success) throw new HttpError(400, "Not a valid email address", "INVALID_CONTACT");
    return { kind: "email", value: email };
  }
  const phone = normalizePhone(value);
  if (!phone) throw new HttpError(400, "Not a valid phone number", "INVALID_CONTACT");
  return { kind: "phone", value: phone };
}

function recipientFor(channel: Channel, lead: LeadRecord, override?: string): string {
  const raw = override?.trim() || (channel === "Email" ? lead.email : lead.phone);
  if (!raw) {
    throw new HttpError(
      422,
      channel === "Email" ? "This lead has no email address. Add one to the lead first." : "This lead has no phone number. Add one to the lead first.",
      "NO_RECIPIENT"
    );
  }
  const key = contactKey(raw);
  if (channel === "Email" && key.kind !== "email") throw new HttpError(400, "An email message needs an email address", "INVALID_CONTACT");
  if (channel === "WhatsApp" && key.kind !== "phone") throw new HttpError(400, "A WhatsApp message needs a phone number", "INVALID_CONTACT");
  return key.value;
}

/**
 * Fills {{business_name}}, {{contact_name}}, {{city}}, {{website}}, {{category}} from the lead.
 * A missing contact name becomes "there" (so "Hi {{contact_name}}," reads "Hi there,"); other unknown fields become blank.
 */
export function renderPlaceholders(text: string, lead: LeadRecord): string {
  const values: Record<string, string | undefined> = {
    business_name: lead.businessName,
    contact_name: lead.contactName?.trim() || "there",
    city: lead.city,
    website: lead.website,
    category: lead.category,
  };
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => values[key.toLowerCase()] ?? "");
}

async function assertNotSuppressed(db: SqlExecutor, orgId: string, recipient: string) {
  const key = contactKey(recipient);
  const { rows } = await db.query<{ reason: string }>(
    "select reason from public.suppressions where organization_id = $1 and kind = $2 and value = $3",
    [orgId, key.kind, key.value]
  );
  if (rows[0]) {
    throw new HttpError(409, "This contact asked not to be contacted (on your opt-out list).", "SUPPRESSED", { reason: rows[0].reason });
  }
}

const isApprover = (role?: string) => ["owner", "founder", "admin"].includes((role ?? "").trim().toLowerCase());

interface MessageRow {
  message_id: string;
  lead_id: string;
  business_name: string | null;
  channel: Channel;
  recipient: string | null;
  subject: string;
  body: string;
  status: MessageStatus;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_reason: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  suppressed: boolean;
}

const toMessage = (r: MessageRow) => ({
  id: r.message_id,
  leadId: r.lead_id,
  businessName: r.business_name,
  channel: r.channel,
  recipient: r.recipient,
  subject: r.subject,
  body: r.body,
  status: r.status,
  createdBy: r.created_by,
  approvedBy: r.approved_by,
  approvedAt: r.approved_at,
  rejectedReason: r.rejected_reason,
  sentAt: r.sent_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  /** True when the recipient is on the opt-out list now; such a message cannot move forward. */
  suppressed: Boolean(r.suppressed),
});
export type OutreachMessage = ReturnType<typeof toMessage>;

const SELECT_MESSAGES = `
  select m.*, l.business_name,
         exists (select 1 from public.suppressions s
                  where s.organization_id = m.organization_id and s.value = m.recipient) as suppressed
    from public.outreach_messages m
    left join public.leads l on l.lead_id = m.lead_id and l.organization_id = m.organization_id`;

// ---------------------------------------------------------------- service
export class OutreachService {
  static async listMessages(orgId: string, filter: { status?: string; leadId?: string } = {}) {
    const db = await getDb();
    const where = ["m.organization_id = $1"];
    const params: unknown[] = [orgId];
    if (filter.status && (MESSAGE_STATUSES as readonly string[]).includes(filter.status)) {
      params.push(filter.status);
      where.push(`m.status = $${params.length}`);
    }
    if (filter.leadId) {
      params.push(filter.leadId);
      where.push(`m.lead_id = $${params.length}`);
    }
    const { rows } = await db.query<MessageRow>(`${SELECT_MESSAGES} where ${where.join(" and ")} order by m.updated_at desc limit 500`, params);
    const { rows: counts } = await db.query<{ status: string; n: number }>(
      "select status, count(*)::int as n from public.outreach_messages where organization_id = $1 group by status",
      [orgId]
    );
    return {
      messages: rows.map(toMessage),
      counts: Object.fromEntries(MESSAGE_STATUSES.map((s) => [s, counts.find((c) => c.status === s)?.n ?? 0])),
    };
  }

  static async getMessage(id: string, orgId: string, q?: SqlExecutor) {
    const db = q ?? (await getDb());
    const { rows } = await db.query<MessageRow>(`${SELECT_MESSAGES} where m.organization_id = $1 and m.message_id = $2`, [orgId, id]);
    if (!rows[0]) throw new HttpError(404, "Message not found", "NOT_FOUND");
    return toMessage(rows[0]);
  }

  static async createDraft(orgId: string, data: unknown, actor: Actor) {
    const input = createMessageSchema.parse(data ?? {});
    const db = await getDb();
    const lead = await LeadsRepository.findById(input.leadId, orgId, db);
    if (!lead) throw new HttpError(404, "Lead not found", "LEAD_NOT_FOUND");
    const recipient = recipientFor(input.channel, lead, input.recipient);
    await assertNotSuppressed(db, orgId, recipient);
    const id = newId("msg");
    await db.query(
      `insert into public.outreach_messages
         (message_id, lead_id, organization_id, channel, subject, body, status, recipient, created_by)
       values ($1, $2, $3, $4, $5, $6, 'Draft', $7, $8)`,
      [
        id,
        lead.leadId,
        orgId,
        input.channel,
        input.channel === "Email" ? renderPlaceholders(input.subject ?? "", lead) : "",
        renderPlaceholders(input.body, lead),
        recipient,
        actor.userId,
      ]
    );
    return this.getMessage(id, orgId, db);
  }

  /** Text can change only before approval. Editing a Rejected message returns it to Draft. */
  static async editMessage(id: string, orgId: string, data: unknown) {
    const input = editMessageSchema.parse(data ?? {});
    const db = await getDb();
    const msg = await this.getMessage(id, orgId, db);
    if (msg.status !== "Draft" && msg.status !== "Rejected") {
      throw new HttpError(422, "Only a draft or a rejected message can be edited. Move it back to draft first.", "NOT_EDITABLE");
    }
    let recipient = msg.recipient ?? "";
    if (input.recipient !== undefined) {
      const key = contactKey(input.recipient);
      if ((msg.channel === "Email") !== (key.kind === "email")) throw new HttpError(400, `A ${msg.channel} message needs ${msg.channel === "Email" ? "an email address" : "a phone number"}`, "INVALID_CONTACT");
      recipient = key.value;
    }
    const { rowCount } = await db.query(
      `update public.outreach_messages
          set subject = $3, body = $4, recipient = $5, status = 'Draft', rejected_reason = null
        where organization_id = $1 and message_id = $2 and status in ('Draft', 'Rejected')`,
      [orgId, id, msg.channel === "Email" ? input.subject ?? msg.subject : "", input.body ?? msg.body, recipient]
    );
    if (rowCount === 0) throw new HttpError(409, "The message changed meanwhile; reload and try again", "CONFLICT");
    return this.getMessage(id, orgId, db);
  }

  /**
   * Moves a message along its workflow. The UPDATE is conditional on the current status, so two
   * clicks (or two people) cannot apply the same step twice.
   */
  static async transition(id: string, orgId: string, to: MessageStatus, actor: Actor, body: unknown = {}) {
    const db = await getDb();
    return db.tx(async (t) => {
      const msg = await this.getMessage(id, orgId, t);
      if (!canMove(msg.status, to)) {
        throw new HttpError(422, `A ${msg.status.replace("_", " ").toLowerCase()} message cannot become ${to.replace("_", " ").toLowerCase()}`, "INVALID_TRANSITION", {
          allowed: TRANSITIONS[msg.status],
        });
      }
      if ((to === "Approved" || to === "Rejected") && !isApprover(actor.role)) {
        throw new HttpError(403, "Only an owner or admin can approve or reject outreach", "FORBIDDEN");
      }
      // Moving forward towards a send always re-checks the opt-out list.
      if (to === "Pending_Approval" || to === "Approved" || to === "Sent") {
        if (!msg.recipient) throw new HttpError(422, "The message has no recipient", "NO_RECIPIENT");
        await assertNotSuppressed(t, orgId, msg.recipient);
      }

      const sets = ["status = $4"];
      const params: unknown[] = [orgId, id, msg.status, to];
      if (to === "Approved") {
        params.push(actor.userId);
        sets.push(`approved_by = $${params.length}`, "approved_at = now()");
      }
      if (to === "Rejected") {
        params.push(rejectSchema.parse(body ?? {}).reason);
        sets.push(`rejected_reason = $${params.length}`);
      }
      if (to === "Draft") sets.push("approved_by = null", "approved_at = null");
      if (to === "Sent") sets.push("sent_at = now()");

      const { rowCount } = await t.query(
        `update public.outreach_messages set ${sets.join(", ")} where organization_id = $1 and message_id = $2 and status = $3`,
        params
      );
      if (rowCount === 0) throw new HttpError(409, "The message changed meanwhile; reload and try again", "CONFLICT");

      if (to === "Approved" || to === "Rejected" || to === "Sent") {
        await AuditLogsRepository.log(
          {
            auditId: "",
            organizationId: orgId,
            userId: actor.userId,
            action: `outreach.${to.toLowerCase()}`,
            resource: `outreach_message:${id}`,
            metadataJson: JSON.stringify({ leadId: msg.leadId, channel: msg.channel }),
          },
          t
        );
      }
      return this.getMessage(id, orgId, t);
    });
  }

  /** Records a reply pasted by the founder. An opt-out (ticked, or matched by OPT_OUT_PATTERN) suppresses the sender. */
  static async logReply(id: string, orgId: string, data: unknown, actor: Actor) {
    const input = replySchema.parse(data ?? {});
    const db = await getDb();
    return db.tx(async (t) => {
      const msg = await this.getMessage(id, orgId, t);
      if (!canMove(msg.status, "Replied")) throw new HttpError(422, "Only a sent message can receive a reply", "INVALID_TRANSITION");
      const optOut = input.optOut || OPT_OUT_PATTERN.test(input.body);
      const intent = optOut ? "NOT_INTERESTED" : input.intent;
      await t.query(
        `insert into public.replies (reply_id, lead_id, organization_id, sender, body, intent, sentiment, status, message_id)
         values ($1, $2, $3, $4, $5, $6, $7, 'Reviewed', $8)`,
        [newId("rep"), msg.leadId, orgId, msg.recipient ?? "", input.body, intent, SENTIMENT[intent], id]
      );
      const { rowCount } = await t.query(
        "update public.outreach_messages set status = 'Replied' where organization_id = $1 and message_id = $2 and status = 'Sent'",
        [orgId, id]
      );
      if (rowCount === 0) throw new HttpError(409, "The message changed meanwhile; reload and try again", "CONFLICT");
      let suppressed = false;
      if (optOut && msg.recipient) {
        suppressed = await this.addSuppressionWith(t, orgId, msg.recipient, "Asked not to be contacted (reply)", "reply", actor);
      }
      return { message: await this.getMessage(id, orgId, t), optOutDetected: optOut, suppressed };
    });
  }

  static async deleteMessage(id: string, orgId: string) {
    const db = await getDb();
    const msg = await this.getMessage(id, orgId, db);
    if (msg.status === "Sent" || msg.status === "Replied") {
      throw new HttpError(422, "A sent message is part of the record and cannot be deleted", "NOT_DELETABLE");
    }
    await db.query("delete from public.outreach_messages where organization_id = $1 and message_id = $2 and status not in ('Sent','Replied')", [orgId, id]);
  }

  static async listReplies(orgId: string) {
    const db = await getDb();
    const { rows } = await db.query<{
      reply_id: string;
      lead_id: string;
      message_id: string | null;
      business_name: string | null;
      sender: string;
      body: string;
      intent: string;
      sentiment: string;
      received_at: string;
    }>(
      `select r.*, l.business_name from public.replies r
         left join public.leads l on l.lead_id = r.lead_id and l.organization_id = r.organization_id
        where r.organization_id = $1 order by r.received_at desc limit 200`,
      [orgId]
    );
    return rows.map((r) => ({
      id: r.reply_id,
      leadId: r.lead_id,
      messageId: r.message_id,
      businessName: r.business_name,
      sender: r.sender,
      body: r.body,
      intent: r.intent,
      sentiment: r.sentiment,
      receivedAt: r.received_at,
    }));
  }

  // ---------------------------------------------------------------- suppression list
  static async listSuppressions(orgId: string) {
    const db = await getDb();
    const { rows } = await db.query<{ suppression_id: string; kind: string; value: string; reason: string; source: string; created_at: string }>(
      "select * from public.suppressions where organization_id = $1 order by created_at desc",
      [orgId]
    );
    return rows.map((r) => ({ id: r.suppression_id, kind: r.kind, value: r.value, reason: r.reason, source: r.source, createdAt: r.created_at }));
  }

  static async addSuppression(orgId: string, data: unknown, actor: Actor) {
    const input = suppressionSchema.parse(data ?? {});
    const db = await getDb();
    const added = await this.addSuppressionWith(db, orgId, input.value, input.reason, "manual", actor);
    return { added, entry: contactKey(input.value) };
  }

  /** Idempotent: adding a contact that is already listed is not an error. */
  private static async addSuppressionWith(db: SqlExecutor, orgId: string, value: string, reason: string, source: "manual" | "reply", actor: Actor) {
    const key = contactKey(value);
    const { rowCount } = await db.query(
      `insert into public.suppressions (suppression_id, organization_id, kind, value, reason, source, created_by)
       values ($1, $2, $3, $4, $5, $6, $7) on conflict (organization_id, kind, value) do nothing`,
      [newId("sup"), orgId, key.kind, key.value, reason, source, actor.userId]
    );
    if (rowCount > 0) {
      await AuditLogsRepository.log(
        { auditId: "", organizationId: orgId, userId: actor.userId, action: "suppression.added", resource: `suppression:${key.kind}`, metadataJson: JSON.stringify({ source }) },
        db
      );
    }
    return rowCount > 0;
  }

  /** Removing someone from the opt-out list re-allows contact, so only an owner or admin may do it, and it is logged. */
  static async removeSuppression(id: string, orgId: string, actor: Actor) {
    if (!isApprover(actor.role)) throw new HttpError(403, "Only an owner or admin can remove an opt-out", "FORBIDDEN");
    const db = await getDb();
    const { rowCount } = await db.query("delete from public.suppressions where organization_id = $1 and suppression_id = $2", [orgId, id]);
    if (rowCount === 0) throw new HttpError(404, "Not on the list", "NOT_FOUND");
    await AuditLogsRepository.log({ auditId: "", organizationId: orgId, userId: actor.userId, action: "suppression.removed", resource: `suppression:${id}` }, db);
  }

  /**
   * Founder/Admin batch approval for Pending_Approval messages.
   * Re-checks suppression list for every single recipient before approving.
   */
  static async bulkApprovePending(orgId: string, actor: Actor, maxCount = 100) {
    if (!isApprover(actor.role)) {
      throw new HttpError(403, "Only an owner or admin can approve outreach", "FORBIDDEN");
    }
    const db = await getDb();
    const cap = Math.min(Math.max(Math.floor(maxCount), 1), 200);
    const { rows } = await db.query<{ message_id: string }>(
      "select message_id from public.outreach_messages where organization_id = $1 and status = 'Pending_Approval' order by created_at asc limit $2",
      [orgId, cap]
    );
    let approved = 0;
    let skippedSuppressed = 0;
    let errors = 0;
    for (const r of rows) {
      try {
        await this.transition(r.message_id, orgId, "Approved", actor);
        approved++;
      } catch (err) {
        if (err instanceof HttpError && err.code === "SUPPRESSED") skippedSuppressed++;
        else errors++;
      }
    }
    return { approved, skippedSuppressed, errors, scanned: rows.length };
  }
}
