import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { OrganizationRecord } from "../infrastructure/persistence/zoho-catalyst/catalyst.types.js";
import { HttpError } from "../common/http-error.js";

const INSERTABLE = ["orgId", "name", "slug", "plan", "credits"] as const;
// Credits are deliberately NOT updatable here: use reserveCredits / refundCredits (atomic).
const UPDATABLE = ["name", "slug", "plan"] as const;

const map = (row: Record<string, unknown>) => fromRow<OrganizationRecord>(row);

export class OrganizationsRepository {
  static async findById(orgId: string, q?: SqlExecutor): Promise<OrganizationRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.organizations where org_id = $1", [orgId]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async findBySlug(slug: string, q?: SqlExecutor): Promise<OrganizationRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.organizations where slug = $1", [slug]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async create(
    data: Omit<OrganizationRecord, "ROWID" | "createdAt" | "updatedAt">,
    q?: SqlExecutor
  ): Promise<OrganizationRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, orgId: data.orgId || newId("org") }, INSERTABLE);
    const { rows } = await db.query(insertSql("organizations", cols), vals);
    return map(rows[0]);
  }

  static async update(orgId: string, data: Partial<OrganizationRecord>, q?: SqlExecutor): Promise<OrganizationRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(orgId, db);
      if (!existing) throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.organizations set ${setClause(cols, 2)} where org_id = $1 returning *`,
      [orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
    return map(rows[0]);
  }

  /**
   * Atomically takes `amount` credits. Returns the new balance, or null when the organization
   * does not exist or has too few credits. Safe across processes (single conditional UPDATE).
   */
  static async reserveCredits(orgId: string, amount: number, q?: SqlExecutor): Promise<number | null> {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("reserveCredits: amount must be a positive integer");
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ credits: number }>(
      "update public.organizations set credits = credits - $2 where org_id = $1 and credits >= $2 returning credits",
      [orgId, amount]
    );
    return rows[0] ? rows[0].credits : null;
  }

  /** Gives back credits taken by reserveCredits (e.g. the run failed). */
  static async refundCredits(orgId: string, amount: number, q?: SqlExecutor): Promise<void> {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("refundCredits: amount must be a positive integer");
    const db = q ?? (await getDb());
    await db.query("update public.organizations set credits = credits + $2 where org_id = $1", [orgId, amount]);
  }
}
