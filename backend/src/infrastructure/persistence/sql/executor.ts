/**
 * The one database seam for the Express API (plan Increment 2, decision D-driver).
 *
 * Repositories write plain parameterised SQL against this interface. Two implementations run the
 * SAME SQL: `pg` against Supabase Postgres in real deployments, and PGlite (Postgres compiled to
 * WASM) in tests and in local development without a Supabase project.
 */
import pg from "pg";

/** The slice of the PGlite API we use (structural, so the backend's CJS build needs no PGlite types). */
interface PgliteQueryable {
  query<T>(
    text: string,
    params?: unknown[],
    options?: { parsers?: Record<number, (v: string) => unknown> }
  ): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(sql: string): Promise<unknown>;
}
interface PgliteLike extends PgliteQueryable {
  transaction<T>(fn: (tx: PgliteQueryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface SqlExecutor {
  readonly kind: "pg" | "pglite";
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  /**
   * Runs `fn` in one transaction; rolls back if it throws. Nested calls reuse the outer transaction.
   * Inside `fn`, use ONLY the executor passed in: PGlite has one connection, so calling the root
   * executor from inside a transaction would wait on that transaction forever.
   */
  tx<T>(fn: (q: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const NUMERIC_OID = 1700;
const INT8_OID = 20;
const toNumber = (v: string) => (v === null ? null : Number(v));

// pg returns numeric/bigint as strings by default; the record types use numbers.
pg.types.setTypeParser(NUMERIC_OID, toNumber as (v: string) => number);
pg.types.setTypeParser(INT8_OID, toNumber as (v: string) => number);

export class PgExecutor implements SqlExecutor {
  readonly kind = "pg" as const;
  constructor(
    private readonly pool: pg.Pool,
    private readonly client?: pg.PoolClient
  ) {}

  static fromUrl(connectionString: string): PgExecutor {
    const pool = new pg.Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    // Without a listener an idle-client error would crash the process.
    pool.on("error", (err) => console.error("[DB] idle client error:", err.message));
    return new PgExecutor(pool);
  }

  async query<T>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await (this.client ?? this.pool).query(text, params as unknown[]);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
  }

  async tx<T>(fn: (q: SqlExecutor) => Promise<T>): Promise<T> {
    if (this.client) return fn(this);
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const result = await fn(new PgExecutor(this.pool, client));
      await client.query("commit");
      return result;
    } catch (err) {
      await client.query("rollback").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    if (!this.client) await this.pool.end();
  }
}

type PgliteTx = PgliteQueryable;

const PGLITE_PARSERS = { [NUMERIC_OID]: toNumber, [INT8_OID]: toNumber } as Record<number, (v: string) => unknown>;

export class PgliteExecutor implements SqlExecutor {
  readonly kind = "pglite" as const;
  /** PGlite is single-connection: serialise top-level work so statements never interleave with a transaction. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: PgliteLike,
    private readonly txHandle?: PgliteTx
  ) {}

  private run<T>(work: () => Promise<T>): Promise<T> {
    if (this.txHandle) return work();
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async query<T>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    return this.run(async () => {
      const target = this.txHandle ?? this.db;
      const res = await target.query<T>(text, params as unknown[], { parsers: PGLITE_PARSERS });
      // Match pg: SELECT reports the rows returned (PGlite reports affectedRows = 0 for SELECT).
      return { rows: res.rows, rowCount: Math.max(res.affectedRows ?? 0, res.rows.length) };
    });
  }

  async tx<T>(fn: (q: SqlExecutor) => Promise<T>): Promise<T> {
    if (this.txHandle) return fn(this);
    return this.run(() => this.db.transaction((t) => fn(new PgliteExecutor(this.db, t))));
  }

  async exec(sql: string): Promise<void> {
    await this.run(() => (this.txHandle ?? this.db).exec(sql));
  }

  async close(): Promise<void> {
    if (!this.txHandle) await this.db.close();
  }
}
