import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { TemplateRecord, ProposalRecord } from "../infrastructure/persistence/records.js";

const TEMPLATE_INSERTABLE = [
  "templateId", "organizationId", "name", "category", "description", "basePrice", "featuresJson",
] as const;
const TEMPLATE_UPDATABLE = ["name", "category", "description", "basePrice", "featuresJson"] as const;
const PROPOSAL_INSERTABLE = [
  "proposalId", "leadId", "organizationId", "title", "totalAmount", "currency", "milestonesJson", "deliverablesJson",
  "status",
] as const;

export class TemplatesRepository {
  /** The organization's own service packages. */
  static async findByOrg(orgId: string, category?: string, q?: SqlExecutor): Promise<TemplateRecord[]> {
    const db = q ?? (await getDb());
    const { rows } =
      category && category !== "All"
        ? await db.query(
            "select * from public.templates where organization_id = $1 and lower(category) = lower($2) order by name",
            [orgId, category]
          )
        : await db.query("select * from public.templates where organization_id = $1 order by name", [orgId]);
    return rows.map((r) => fromRow<TemplateRecord>(r));
  }

  static async findById(templateId: string, orgId: string, q?: SqlExecutor): Promise<TemplateRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.templates where template_id = $1 and organization_id = $2", [templateId, orgId]);
    return rows[0] ? fromRow<TemplateRecord>(rows[0]) : null;
  }

  static async create(data: Omit<TemplateRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<TemplateRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, templateId: data.templateId || newId("tpl") }, TEMPLATE_INSERTABLE);
    const { rows } = await db.query(insertSql("templates", cols), vals);
    return fromRow<TemplateRecord>(rows[0]);
  }

  static async update(templateId: string, orgId: string, data: Partial<TemplateRecord>, q?: SqlExecutor): Promise<TemplateRecord | null> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, TEMPLATE_UPDATABLE);
    if (cols.length === 0) return this.findById(templateId, orgId, db);
    const { rows } = await db.query(
      `update public.templates set ${setClause(cols, 3)} where template_id = $1 and organization_id = $2 returning *`,
      [templateId, orgId, ...vals]
    );
    return rows[0] ? fromRow<TemplateRecord>(rows[0]) : null;
  }

  static async delete(templateId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const res = await db.query("delete from public.templates where template_id = $1 and organization_id = $2", [templateId, orgId]);
    return res.rowCount > 0;
  }

  static async findProposalsByOrg(orgId: string, q?: SqlExecutor): Promise<ProposalRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.proposals where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map((r) => fromRow<ProposalRecord>(r));
  }

  static async createProposal(data: Omit<ProposalRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<ProposalRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, proposalId: data.proposalId || newId("prop") }, PROPOSAL_INSERTABLE);
    const { rows } = await db.query(insertSql("proposals", cols), vals);
    return fromRow<ProposalRecord>(rows[0]);
  }
}
