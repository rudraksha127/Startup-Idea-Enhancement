import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { ClientRecord } from "../infrastructure/persistence/zoho-catalyst/catalyst.types.js";

const INSERTABLE = [
  "clientId", "organizationId", "name", "domain", "type", "location", "phone", "email", "contactPerson", "status",
  "totalValue", "projectsCount",
] as const;
const UPDATABLE = INSERTABLE.filter((k) => k !== "clientId" && k !== "organizationId");

const map = (r: Record<string, unknown>) => fromRow<ClientRecord>(r);

export class ClientsRepository {
  static async findByOrg(orgId: string, q?: SqlExecutor): Promise<ClientRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.clients where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map(map);
  }

  /** Tenant-scoped lookup. */
  static async findById(clientId: string, orgId: string, q?: SqlExecutor): Promise<ClientRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.clients where client_id = $1 and organization_id = $2", [
      clientId,
      orgId,
    ]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async create(data: Omit<ClientRecord, "ROWID" | "createdAt" | "updatedAt">, q?: SqlExecutor): Promise<ClientRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, clientId: data.clientId || newId("cli") }, INSERTABLE);
    const { rows } = await db.query(insertSql("clients", cols), vals);
    return map(rows[0]);
  }

  static async update(clientId: string, orgId: string, data: Partial<ClientRecord>, q?: SqlExecutor): Promise<ClientRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(clientId, orgId, db);
      if (!existing) throw new HttpError(404, "Clients record not found", "NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.clients set ${setClause(cols, 3)} where client_id = $1 and organization_id = $2 returning *`,
      [clientId, orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Clients record not found", "NOT_FOUND");
    return map(rows[0]);
  }

  static async delete(clientId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rowCount } = await db.query("delete from public.clients where client_id = $1 and organization_id = $2", [
      clientId,
      orgId,
    ]);
    return rowCount > 0;
  }
}
