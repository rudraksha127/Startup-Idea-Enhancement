/**
 * Chooses and opens the database for the Express API. Fails closed: there is no silent
 * in-memory fallback outside tests.
 *
 *   DATABASE_URL=postgresql://…   Supabase Postgres via `pg` (the pooler URL). Required in production.
 *   DATABASE_URL=pglite:memory    In-process Postgres, discarded on exit (local experiments).
 *   DATABASE_URL=pglite:./.data/x File-backed in-process Postgres (local dev without Supabase).
 *   (unset, NODE_ENV=test)        pglite:memory.
 *
 * PGlite databases get the Supabase migrations applied automatically. Real Supabase databases are
 * migrated with the Supabase CLI, never by the API at startup.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { PgExecutor, PgliteExecutor, type SqlExecutor } from "./executor.js";

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(`[DB] ${message}`);
    this.name = "DatabaseConfigError";
  }
}

export type DatabaseTarget =
  | { kind: "pg"; url: string }
  | { kind: "pglite"; dataDir: string | null };

export function parseDatabaseTarget(env: Record<string, string | undefined>): DatabaseTarget {
  const raw = env.DATABASE_URL?.trim();
  const nodeEnv = env.NODE_ENV ?? "development";
  if (!raw) {
    if (nodeEnv === "test") return { kind: "pglite", dataDir: null };
    throw new DatabaseConfigError(
      "DATABASE_URL is not set. Use your Supabase connection-pooler URL, or pglite:./.data/agencyos for local development."
    );
  }
  if (/^postgres(ql)?:\/\//i.test(raw)) {
    try {
      new URL(raw);
    } catch {
      throw new DatabaseConfigError("DATABASE_URL is not a valid postgres URL");
    }
    return { kind: "pg", url: raw };
  }
  if (raw.startsWith("pglite:")) {
    if (nodeEnv === "production") {
      throw new DatabaseConfigError("pglite is for tests and local development only; production needs a postgres URL");
    }
    const target = raw.slice("pglite:".length);
    return { kind: "pglite", dataDir: target === "memory" || target === "" ? null : target };
  }
  throw new DatabaseConfigError("DATABASE_URL must start with postgres://, postgresql:// or pglite:");
}

/** Roles Supabase creates before user migrations; the platform migration revokes grants from them. */
const SUPABASE_ROLES_PRELUDE = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now());
`;

export function resolveMigrationsDir(env: Record<string, string | undefined> = process.env): string {
  const candidates = [
    env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), "supabase/migrations"),
    path.resolve(process.cwd(), "../supabase/migrations"),
  ].filter(Boolean) as string[];
  const found = candidates.find((dir) => existsSync(dir));
  if (!found) throw new DatabaseConfigError(`Migrations directory not found (looked in: ${candidates.join(", ")})`);
  return found;
}

export async function applyMigrations(db: PgliteExecutor, dir: string): Promise<string[]> {
  await db.exec(SUPABASE_ROLES_PRELUDE);
  const done = new Set(
    (await db.query<{ name: string }>("select name from public.schema_migrations")).rows.map((r) => r.name)
  );
  const applied: string[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(path.join(dir, file), "utf8");
    await db.tx(async (t) => {
      await (t as PgliteExecutor).exec(sql);
      await t.query("insert into public.schema_migrations (name) values ($1)", [file]);
    });
    applied.push(file);
  }
  return applied;
}

export async function openDatabase(target: DatabaseTarget, env: Record<string, string | undefined> = process.env): Promise<SqlExecutor> {
  if (target.kind === "pg") {
    const db = PgExecutor.fromUrl(target.url);
    await db.query("select 1");
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = target.dataDir ? new PGlite(target.dataDir) : new PGlite();
  await pglite.waitReady;
  const db = new PgliteExecutor(pglite as unknown as ConstructorParameters<typeof PgliteExecutor>[0]);
  await applyMigrations(db, resolveMigrationsDir(env));
  return db;
}

let current: Promise<SqlExecutor> | null = null;

/** The process-wide database. Opened on first use from DATABASE_URL / NODE_ENV. */
export function getDb(): Promise<SqlExecutor> {
  if (!current) {
    current = (async () => openDatabase(parseDatabaseTarget(process.env)))();
    current.catch(() => {
      current = null;
    });
  }
  return current;
}

/** Test seam: replace the process-wide database (pass null to reopen from env on next use). */
export function setDb(db: SqlExecutor | null): void {
  current = db ? Promise.resolve(db) : null;
}

export async function closeDb(): Promise<void> {
  if (!current) return;
  const db = await current.catch(() => null);
  current = null;
  await db?.close();
}
