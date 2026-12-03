import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { AuditLogRecord } from "../infrastructure/persistence/records.js";

const INSERTABLE = ["auditId", "organizationId", "userId", "action", "resource", "ip", "userAgent", "metadataJson"] as const;

/** Append-only: the schema revokes UPDATE/DELETE on audit_logs, and this repository offers neither. */
export class AuditLogsRepository {
  static async log(data: Omit<AuditLogRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<AuditLogRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, auditId: data.auditId || newId("aud") }, INSERTABLE);
    const { rows } = await db.query(insertSql("audit_logs", cols), vals);
    return fromRow<AuditLogRecord>(rows[0]);
  }

  static async findByOrg(orgId: string, limit: number = 50, q?: SqlExecutor): Promise<AuditLogRecord[]> {
    const db = q ?? (await getDb());
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 1000);
    const { rows } = await db.query(
      `select * from public.audit_logs where organization_id = $1 order by created_at desc limit ${safeLimit}`,
      [orgId]
    );
    return rows.map((r) => fromRow<AuditLogRecord>(r));
  }
}
