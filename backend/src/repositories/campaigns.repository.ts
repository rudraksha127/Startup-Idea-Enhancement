import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import {
  CampaignRecord,
  OutreachMessageRecord,
  ReplyRecord,
  MeetingRecord,
} from "../infrastructure/persistence/records.js";

const INSERTABLE = [
  "campaignId", "organizationId", "name", "service", "channel", "audience", "status", "sentCount", "openRate",
  "replyRate", "meetingCount", "leadsTargeted", "openedCount", "repliedCount", "convertedCount", "templateSubject",
  "dryRunMode",
] as const;
const UPDATABLE = INSERTABLE.filter((k) => k !== "campaignId" && k !== "organizationId");
const MESSAGE_INSERTABLE = [
  "messageId", "campaignId", "leadId", "organizationId", "channel", "subject", "body", "status", "sentAt",
] as const;
const REPLY_INSERTABLE = [
  "replyId", "leadId", "organizationId", "sender", "body", "intent", "sentiment", "status", "receivedAt",
] as const;
const MEETING_INSERTABLE = [
  "meetingId", "leadId", "organizationId", "title", "scheduledAt", "durationMinutes", "meetLink", "status",
  "attendeesJson",
] as const;

const map = (r: Record<string, unknown>) => fromRow<CampaignRecord>(r);

export class CampaignsRepository {
  static async findByOrg(orgId: string, q?: SqlExecutor): Promise<CampaignRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.campaigns where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map(map);
  }

  /** Tenant-scoped lookup. */
  static async findById(campaignId: string, orgId: string, q?: SqlExecutor): Promise<CampaignRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.campaigns where campaign_id = $1 and organization_id = $2", [
      campaignId,
      orgId,
    ]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async create(data: Omit<CampaignRecord, "ROWID" | "createdAt" | "updatedAt">, q?: SqlExecutor): Promise<CampaignRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, campaignId: data.campaignId || newId("camp") }, INSERTABLE);
    const { rows } = await db.query(insertSql("campaigns", cols), vals);
    return map(rows[0]);
  }

  static async update(campaignId: string, orgId: string, data: Partial<CampaignRecord>, q?: SqlExecutor): Promise<CampaignRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(campaignId, orgId, db);
      if (!existing) throw new HttpError(404, "Campaigns record not found", "NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.campaigns set ${setClause(cols, 3)} where campaign_id = $1 and organization_id = $2 returning *`,
      [campaignId, orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Campaigns record not found", "NOT_FOUND");
    return map(rows[0]);
  }

  static async delete(campaignId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rowCount } = await db.query("delete from public.campaigns where campaign_id = $1 and organization_id = $2", [
      campaignId,
      orgId,
    ]);
    return rowCount > 0;
  }

  /** Messages in the organization, optionally for one campaign (empty campaignId = all). */
  static async findMessages(campaignId: string, orgId: string, q?: SqlExecutor): Promise<OutreachMessageRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = campaignId
      ? await db.query(
          "select * from public.outreach_messages where organization_id = $1 and campaign_id = $2 order by created_at desc",
          [orgId, campaignId]
        )
      : await db.query("select * from public.outreach_messages where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map((r) => fromRow<OutreachMessageRecord>(r));
  }

  static async createMessage(data: Omit<OutreachMessageRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<OutreachMessageRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, messageId: data.messageId || newId("msg") }, MESSAGE_INSERTABLE);
    const { rows } = await db.query(insertSql("outreach_messages", cols), vals);
    return fromRow<OutreachMessageRecord>(rows[0]);
  }

  static async findReplies(orgId: string, q?: SqlExecutor): Promise<ReplyRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.replies where organization_id = $1 order by received_at desc", [orgId]);
    return rows.map((r) => fromRow<ReplyRecord>(r));
  }

  static async createReply(data: Omit<ReplyRecord, "ROWID">, q?: SqlExecutor): Promise<ReplyRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, replyId: data.replyId || newId("rep") }, REPLY_INSERTABLE);
    const { rows } = await db.query(insertSql("replies", cols), vals);
    return fromRow<ReplyRecord>(rows[0]);
  }

  static async findMeetings(orgId: string, q?: SqlExecutor): Promise<MeetingRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.meetings where organization_id = $1 order by scheduled_at", [orgId]);
    return rows.map((r) => fromRow<MeetingRecord>(r));
  }

  static async createMeeting(data: Omit<MeetingRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<MeetingRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, meetingId: data.meetingId || newId("meet") }, MEETING_INSERTABLE);
    const { rows } = await db.query(insertSql("meetings", cols), vals);
    return fromRow<MeetingRecord>(rows[0]);
  }
}
