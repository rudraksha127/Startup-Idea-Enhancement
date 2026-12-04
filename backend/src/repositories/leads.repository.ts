import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { LeadRecord, LeadAuditRecord, LeadNoteRecord, LeadStageEventRecord } from "../infrastructure/persistence/records.js";
import type { Stage } from "../modules/leads/stages.js";

export type DuplicateReason = "googlePlaceId" | "osmId" | "domain" | "phone" | "email";
export interface DuplicateMatch {
  lead: LeadRecord;
  reason: DuplicateReason;
}

const LEAD_INSERTABLE = [
  "leadId", "organizationId", "businessName", "category", "address", "city", "phone", "website", "rating",
  "reviewCount", "opportunityScore", "stage", "source", "sourceAttribution", "googlePlaceId", "osmId", "contactName", "email",
  "domain", "phoneNormalized", "lostReason",
] as const;
// leadId and organizationId never change; stage and convertedClientId only change through
// changeStage / markConverted, which also write the stage-event history.
const LEAD_UPDATABLE = LEAD_INSERTABLE.filter(
  (k) => k !== "leadId" && k !== "organizationId" && k !== "stage"
);
const AUDIT_INSERTABLE = [
  "auditId", "leadId", "organizationId", "performanceScore", "seoScore", "accessibilityScore", "mobileScore",
  "detectedTech", "issuesJson",
] as const;
const NOTE_INSERTABLE = ["noteId", "leadId", "organizationId", "author", "text"] as const;

const mapLead = (r: Record<string, unknown>) => fromRow<LeadRecord>(r);

/** Escapes LIKE wildcards so user search text is matched literally. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);

export class LeadsRepository {
  static async findByOrg(
    orgId: string,
    options: { search?: string; category?: string; stage?: string; source?: string | string[]; createdFrom?: Date; limit?: number; offset?: number } = {},
    q?: SqlExecutor
  ): Promise<{ leads: LeadRecord[]; total: number }> {
    const db = q ?? (await getDb());
    const where = ["organization_id = $1"];
    const params: unknown[] = [orgId];
    if (options.stage) {
      params.push(options.stage);
      where.push(`stage = $${params.length}`);
    }
    if (options.category) {
      params.push(options.category);
      where.push(`lower(category) = lower($${params.length})`);
    }
    if (Array.isArray(options.source)) {
      params.push(options.source);
      where.push(`source = any($${params.length}::text[])`);
    } else if (options.source) {
      params.push(options.source);
      where.push(`source = $${params.length}`);
    }
    if (options.createdFrom) {
      params.push(options.createdFrom.toISOString());
      where.push(`created_at >= $${params.length}::timestamptz`);
    }
    if (options.search) {
      params.push(`%${likeEscape(options.search)}%`);
      where.push(
        `(business_name ilike $${params.length} or city ilike $${params.length} or contact_name ilike $${params.length}` +
          ` or email ilike $${params.length} or domain ilike $${params.length})`
      );
    }
    const whereSql = where.join(" and ");
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 50), 1), 10000);
    const offset = Math.max(Math.floor(options.offset ?? 0), 0);
    const total = (await db.query<{ n: number }>(`select count(*)::int as n from public.leads where ${whereSql}`, params))
      .rows[0].n;
    const { rows } = await db.query(
      `select * from public.leads where ${whereSql}
       order by opportunity_score desc nulls last, created_at desc
       limit ${limit} offset ${offset}`,
      params
    );
    return { leads: rows.map(mapLead), total };
  }

  /** Always tenant-scoped: a lead is only visible inside its own organization. */
  static async findById(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.leads where lead_id = $1 and organization_id = $2", [leadId, orgId]);
    return rows[0] ? mapLead(rows[0]) : null;
  }

  static async findByGooglePlaceId(googlePlaceId: string, orgId: string, q?: SqlExecutor): Promise<LeadRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.leads where google_place_id = $1 and organization_id = $2",
      [googlePlaceId, orgId]
    );
    return rows[0] ? mapLead(rows[0]) : null;
  }

  static async findByWebsite(website: string, orgId: string, q?: SqlExecutor): Promise<LeadRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.leads where website = $1 and organization_id = $2 order by created_at limit 1",
      [website, orgId]
    );
    return rows[0] ? mapLead(rows[0]) : null;
  }

  static async findByName(businessName: string, orgId: string, q?: SqlExecutor): Promise<LeadRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.leads where business_name = $1 and organization_id = $2 order by created_at limit 1",
      [businessName, orgId]
    );
    return rows[0] ? mapLead(rows[0]) : null;
  }

  static async create(leadData: Omit<LeadRecord, "ROWID" | "createdAt" | "updatedAt">, q?: SqlExecutor): Promise<LeadRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...leadData, leadId: leadData.leadId || newId("lead") }, LEAD_INSERTABLE);
    const { rows } = await db.query(insertSql("leads", cols), vals);
    return mapLead(rows[0]);
  }

  static async update(leadId: string, orgId: string, data: Partial<LeadRecord>, q?: SqlExecutor): Promise<LeadRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, LEAD_UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(leadId, orgId, db);
      if (!existing) throw new HttpError(404, "Leads record not found", "NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.leads set ${setClause(cols, 3)} where lead_id = $1 and organization_id = $2 returning *`,
      [leadId, orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Leads record not found", "NOT_FOUND");
    return mapLead(rows[0]);
  }

  /** Lead count per stage for the organization (stages with no leads are absent). */
  static async countByStage(orgId: string, q?: SqlExecutor): Promise<Record<string, number>> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ stage: string; n: number }>(
      "select stage, count(*)::int as n from public.leads where organization_id = $1 group by stage",
      [orgId]
    );
    return Object.fromEntries(rows.map((r) => [r.stage, r.n]));
  }

  /**
   * First existing lead in the org that shares a dedupe key, checked in a fixed order of
   * strength. Keys must already be normalised (normalize.ts). `excludeLeadId` skips the lead
   * being edited.
   */
  static async findDuplicate(
    orgId: string,
    keys: { googlePlaceId?: string; osmId?: string; domain?: string; phoneNormalized?: string; email?: string },
    excludeLeadId?: string,
    q?: SqlExecutor
  ): Promise<DuplicateMatch | null> {
    const db = q ?? (await getDb());
    const checks: Array<[DuplicateReason, string, string | undefined]> = [
      ["googlePlaceId", "google_place_id = $2", keys.googlePlaceId],
      ["osmId", "osm_id = $2", keys.osmId],
      ["domain", "domain = $2", keys.domain],
      ["phone", "phone_normalized = $2", keys.phoneNormalized],
      ["email", "lower(email) = lower($2)", keys.email],
    ];
    for (const [reason, cond, value] of checks) {
      if (!value) continue;
      const { rows } = await db.query(
        `select * from public.leads where organization_id = $1 and ${cond} and lead_id <> $3 order by created_at limit 1`,
        [orgId, value, excludeLeadId ?? ""]
      );
      if (rows[0]) return { lead: mapLead(rows[0]), reason };
    }
    return null;
  }

  /** Locks the lead row for the rest of the transaction. Use only inside `db.tx`. */
  static async findByIdForUpdate(leadId: string, orgId: string, q: SqlExecutor): Promise<LeadRecord | null> {
    const { rows } = await q.query("select * from public.leads where lead_id = $1 and organization_id = $2 for update", [
      leadId,
      orgId,
    ]);
    return rows[0] ? mapLead(rows[0]) : null;
  }

  /**
   * Compare-and-set stage change plus its history event. Returns null when the lead is no longer
   * in `from` (someone else moved it first). Call inside a transaction.
   */
  static async changeStage(
    leadId: string,
    orgId: string,
    change: { from: Stage; to: Stage; changedBy?: string; reason?: string; lostReason?: string | null; convertedClientId?: string },
    q: SqlExecutor
  ): Promise<LeadRecord | null> {
    const params: unknown[] = [leadId, orgId, change.from, change.to];
    const sets = ["stage = $4", "updated_at = now()"];
    if (change.lostReason !== undefined) {
      params.push(change.lostReason);
      sets.push(`lost_reason = $${params.length}`);
    }
    if (change.convertedClientId) {
      params.push(change.convertedClientId);
      sets.push(`converted_client_id = $${params.length}`);
    }
    const { rows } = await q.query(
      `update public.leads set ${sets.join(", ")} where lead_id = $1 and organization_id = $2 and stage = $3 returning *`,
      params
    );
    if (!rows[0]) return null;
    await this.addStageEvent({ leadId, organizationId: orgId, fromStage: change.from, toStage: change.to, changedBy: change.changedBy, reason: change.reason }, q);
    return mapLead(rows[0]);
  }

  static async addStageEvent(
    event: Omit<LeadStageEventRecord, "eventId" | "createdAt">,
    q?: SqlExecutor
  ): Promise<LeadStageEventRecord> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `insert into public.lead_stage_events (event_id, lead_id, organization_id, from_stage, to_stage, changed_by, reason)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [newId("lse"), event.leadId, event.organizationId, event.fromStage ?? null, event.toStage, event.changedBy ?? null, event.reason ?? null]
    );
    return fromRow<LeadStageEventRecord>(rows[0]);
  }

  static async getStageEvents(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadStageEventRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.lead_stage_events where lead_id = $1 and organization_id = $2 order by created_at, event_id",
      [leadId, orgId]
    );
    return rows.map((r) => fromRow<LeadStageEventRecord>(r));
  }

  static async delete(leadId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rowCount } = await db.query("delete from public.leads where lead_id = $1 and organization_id = $2", [leadId, orgId]);
    return rowCount > 0;
  }

  /** The most recent audit for the lead. */
  static async getAudit(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadAuditRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.lead_audits where lead_id = $1 and organization_id = $2 order by created_at desc limit 1",
      [leadId, orgId]
    );
    return rows[0] ? fromRow<LeadAuditRecord>(rows[0]) : null;
  }

  static async saveAudit(auditData: Omit<LeadAuditRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<LeadAuditRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...auditData, auditId: auditData.auditId || newId("audit") }, AUDIT_INSERTABLE);
    const { rows } = await db.query(insertSql("lead_audits", cols), vals);
    return fromRow<LeadAuditRecord>(rows[0]);
  }

  /** The organization's most recent audits, newest first, with the audited lead's name and website. */
  static async findRecentAudits(
    orgId: string,
    limit = 50,
    q?: SqlExecutor
  ): Promise<Array<LeadAuditRecord & { businessName: string; website: string | null }>> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `select a.*, l.business_name, l.website from public.lead_audits a
       join public.leads l on l.lead_id = a.lead_id and l.organization_id = a.organization_id
       where a.organization_id = $1 order by a.created_at desc limit $2`,
      [orgId, limit]
    );
    return rows.map((row) => fromRow<LeadAuditRecord & { businessName: string; website: string | null }>(row));
  }

  static async getNotes(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadNoteRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.lead_notes where lead_id = $1 and organization_id = $2 order by created_at desc",
      [leadId, orgId]
    );
    return rows.map((r) => fromRow<LeadNoteRecord>(r));
  }

  static async addNote(noteData: Omit<LeadNoteRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<LeadNoteRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...noteData, noteId: noteData.noteId || newId("note") }, NOTE_INSERTABLE);
    const { rows } = await db.query(insertSql("lead_notes", cols), vals);
    return fromRow<LeadNoteRecord>(rows[0]);
  }
}
