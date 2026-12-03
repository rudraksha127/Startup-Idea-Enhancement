// @vitest-environment node
/**
 * Increment 2 foundation: database selection fails closed, migrations apply to PGlite,
 * transactions commit/roll back, values map to the record types, and a file-backed
 * database keeps its data across a restart.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  DatabaseConfigError,
  applyMigrations,
  openDatabase,
  parseDatabaseTarget,
  resolveMigrationsDir,
} from "../../backend/src/infrastructure/persistence/sql/database.js";
import { PgliteExecutor, type SqlExecutor } from "../../backend/src/infrastructure/persistence/sql/executor.js";
import { fromRow, toColumns } from "../../backend/src/infrastructure/persistence/sql/rows.js";

describe("database target selection", () => {
  it("refuses to start without DATABASE_URL outside tests", () => {
    expect(() => parseDatabaseTarget({ NODE_ENV: "development" })).toThrow(DatabaseConfigError);
    expect(() => parseDatabaseTarget({ NODE_ENV: "production" })).toThrow(DatabaseConfigError);
  });

  it("uses in-memory PGlite only under NODE_ENV=test", () => {
    expect(parseDatabaseTarget({ NODE_ENV: "test" })).toEqual({ kind: "pglite", dataDir: null });
  });

  it("accepts postgres URLs and rejects other schemes", () => {
    expect(parseDatabaseTarget({ DATABASE_URL: "postgresql://u:p@db.example.com:6543/postgres" }).kind).toBe("pg");
    expect(() => parseDatabaseTarget({ DATABASE_URL: "mysql://x" })).toThrow(DatabaseConfigError);
  });

  it("never allows PGlite in production", () => {
    expect(() => parseDatabaseTarget({ DATABASE_URL: "pglite:./.data/x", NODE_ENV: "production" })).toThrow(
      DatabaseConfigError
    );
    expect(parseDatabaseTarget({ DATABASE_URL: "pglite:./.data/x", NODE_ENV: "development" })).toEqual({
      kind: "pglite",
      dataDir: "./.data/x",
    });
  });
});

describe("PGlite executor", () => {
  const opened: SqlExecutor[] = [];
  const tmpDirs: string[] = [];
  afterAll(async () => {
    for (const db of opened) await db.close().catch(() => undefined);
    for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
  });

  async function fresh(dataDir: string | null = null) {
    const db = await openDatabase({ kind: "pglite", dataDir });
    opened.push(db);
    return db;
  }

  it("applies the Supabase migrations once (idempotent)", async () => {
    const db = await fresh();
    const tables = await db.query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name = 'leads'"
    );
    expect(tables.rows[0].n).toBe(1);
    expect(await applyMigrations(db as PgliteExecutor, resolveMigrationsDir())).toEqual([]);
  });

  it("maps numerics to numbers, timestamps to ISO strings and NULL to absent", async () => {
    const db = await fresh();
    await db.query("insert into public.organizations (org_id, name, slug, credits) values ('o1','O','o1',5)");
    await db.query(
      "insert into public.leads (lead_id, organization_id, business_name, source, rating, phone) values ('l1','o1','B','test',4.5,null)"
    );
    const row = (await db.query<Record<string, unknown>>("select * from public.leads where lead_id = 'l1'")).rows[0];
    const lead = fromRow<Record<string, unknown>>(row);
    expect(lead.rating).toBe(4.5);
    expect(lead.businessName).toBe("B");
    expect(typeof lead.createdAt).toBe("string");
    expect(new Date(lead.createdAt as string).toISOString()).toBe(lead.createdAt);
    expect("phone" in lead).toBe(false);
  });

  it("commits a transaction and rolls one back on error", async () => {
    const db = await fresh();
    await db.tx(async (t) => {
      await t.query("insert into public.organizations (org_id, name, slug) values ('ok','OK','ok')");
    });
    await expect(
      db.tx(async (t) => {
        await t.query("insert into public.organizations (org_id, name, slug) values ('gone','G','gone')");
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    const ids = (await db.query<{ org_id: string }>("select org_id from public.organizations order by org_id")).rows.map(
      (r) => r.org_id
    );
    expect(ids).toEqual(["ok"]);
  });

  it("enforces the schema's constraints (credits never negative)", async () => {
    const db = await fresh();
    await db.query("insert into public.organizations (org_id, name, slug, credits) values ('c','C','c',0)");
    await expect(db.query("update public.organizations set credits = credits - 1 where org_id = 'c'")).rejects.toThrow();
  });

  it("keeps data across a restart when file-backed", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "agencyos-pglite-"));
    tmpDirs.push(dir);
    const first = await openDatabase({ kind: "pglite", dataDir: dir });
    await first.query("insert into public.organizations (org_id, name, slug) values ('persist','P','persist')");
    await first.close();

    const second = await fresh(dir);
    const rows = (await second.query<{ name: string }>("select name from public.organizations where org_id = 'persist'")).rows;
    expect(rows).toEqual([{ name: "P" }]);
  }, 30_000); // two cold PGlite boots on disk; slow when the whole suite runs in parallel
});

describe("row helpers", () => {
  it("only writes allowed fields, in snake_case", () => {
    const { cols, vals } = toColumns(
      { businessName: "X", organizationId: "o", evil: "drop", website: undefined, phone: null },
      ["businessName", "organizationId", "website", "phone"]
    );
    expect(cols).toEqual(["business_name", "organization_id", "phone"]);
    expect(vals).toEqual(["X", "o", null]);
  });
});
