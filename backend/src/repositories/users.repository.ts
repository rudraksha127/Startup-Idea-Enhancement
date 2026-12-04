import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { UserRecord } from "../infrastructure/persistence/records.js";

const INSERTABLE = ["userId", "organizationId", "name", "email", "passwordHash", "role", "status", "inviteTokenHash", "inviteExpiresAt"] as const;
// Identity and tenant (userId, organizationId) can never change through an update.
const UPDATABLE = ["name", "email", "passwordHash", "role", "status", "inviteTokenHash", "inviteExpiresAt"] as const;

const map = (row: Record<string, unknown>) => fromRow<UserRecord>(row);

function normalise<T extends Partial<UserRecord>>(data: T): T {
  return data.email ? { ...data, email: data.email.toLowerCase() } : data;
}

export class UsersRepository {
  static async findById(userId: string, q?: SqlExecutor): Promise<UserRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.users where user_id = $1", [userId]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async findByEmail(email: string, q?: SqlExecutor): Promise<UserRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.users where lower(email) = lower($1)", [email]);
    return rows[0] ? map(rows[0]) : null;
  }

  /** Looks up a pending invitation by the SHA-256 of its token. */
  static async findByInviteHash(tokenHash: string, q?: SqlExecutor): Promise<UserRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.users where invite_token_hash = $1 and status = 'invited'", [tokenHash]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async findByOrg(organizationId: string, q?: SqlExecutor): Promise<UserRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.users where organization_id = $1 order by created_at", [
      organizationId,
    ]);
    return rows.map(map);
  }

  static async create(data: Omit<UserRecord, "ROWID" | "createdAt" | "updatedAt">, q?: SqlExecutor): Promise<UserRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(normalise({ ...data, userId: data.userId || newId("usr") }), INSERTABLE);
    const { rows } = await db.query(insertSql("users", cols), vals);
    return map(rows[0]);
  }

  /** Tenant-scoped update: only touches a user that belongs to `orgId`. Returns null otherwise. */
  static async updateInOrg(
    userId: string,
    orgId: string,
    data: Partial<UserRecord>,
    q?: SqlExecutor
  ): Promise<UserRecord | null> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(normalise(data), UPDATABLE);
    if (cols.length === 0) {
      const { rows } = await db.query("select * from public.users where user_id = $1 and organization_id = $2", [
        userId,
        orgId,
      ]);
      return rows[0] ? map(rows[0]) : null;
    }
    const { rows } = await db.query(
      `update public.users set ${setClause(cols, 3)} where user_id = $1 and organization_id = $2 returning *`,
      [userId, orgId, ...vals]
    );
    return rows[0] ? map(rows[0]) : null;
  }

  /** Tenant-scoped delete: only removes a user that belongs to `orgId`. */
  static async deleteInOrg(userId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rowCount } = await db.query("delete from public.users where user_id = $1 and organization_id = $2", [
      userId,
      orgId,
    ]);
    return rowCount > 0;
  }
}
