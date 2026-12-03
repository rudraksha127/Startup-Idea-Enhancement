import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { LeadRecord, LeadAuditRecord, LeadNoteRecord } from "../infrastructure/persistence/zoho-catalyst/catalyst.types.js";

const LEAD_INSERTABLE = [
  "leadId", "organizationId", "businessName", "category", "address", "city", "phone", "website", "rating",
  "reviewCount", "opportunityScore", "qualificationStatus", "source", "sourceAttribution", "googlePlaceId",
] as const;
// leadId and organizationId can never change through an update.
const LEAD_UPDATABLE = LEAD_INSERTABLE.filter((k) => k !== "leadId" && k !== "organizationId");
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
    options: { search?: string; category?: string; status?: string; limit?: number; offset?: number } = {},
    q?: SqlExecutor
  ): Promise<{ leads: LeadRecord[]; total: number }> {
    const db = q ?? (await getDb());
    const where = ["organization_id = $1"];
    const params: unknown[] = [orgId];
    if (options.status) {
      params.push(options.status);
      where.push(`qualification_status = $${params.length}`);
    }
    if (options.category) {
      params.push(options.category);
      where.push(`lower(category) = lower($${params.length})`);
    }
    if (options.search) {
      params.push(`%${likeEscape(options.search)}%`);
      where.push(`(business_name ilike $${params.length} or city ilike $${params.length})`);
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
