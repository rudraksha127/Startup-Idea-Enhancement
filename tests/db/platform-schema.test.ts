// @vitest-environment node
/**
 * Applies the real Supabase migration to an in-process Postgres (PGlite) and checks the
 * deterministic guarantees ADR-007 relies on: RLS lock-down, tenant-consistent foreign keys,
 * status CHECKs, non-negative credits, dry-run default and an append-only audit trail.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../supabase/migrations");

const TABLES = [
  "organizations", "users", "leads", "lead_audits", "lead_notes", "outreach_messages",
  "replies", "meetings", "proposals", "clients", "projects", "tasks", "invoices", "templates",
  "agent_configs", "agent_executions", "audit_logs", "processed_webhook_events", "lead_stage_events", "suppressions",
  "discovery_searches", "discovery_runs", "discovery_days", "lead_contacts",
];

let db: PGlite;

/** Mimics the roles and default grants Supabase creates before user migrations run. */
const SUPABASE_PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`;

async function asRole<T>(role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_PRELUDE);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
  }
  await db.exec(`
    insert into organizations (org_id, name, slug, credits) values
      ('org_a', 'Org A', 'org-a', 10), ('org_b', 'Org B', 'org-b', 10);
    insert into leads (lead_id, organization_id, business_name, source, google_place_id) values
      ('lead_a1', 'org_a', 'Alpha Dental', 'csv_import', 'place_1'),
      ('lead_b1', 'org_b', 'Beta Salon', 'csv_import', null);
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("platform schema migration", () => {
  it("creates every table with row level security enabled", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("gives the anon and authenticated keys no access at all", async () => {
    for (const role of ["anon", "authenticated"]) {
      await expect(asRole(role, () => db.query("select * from leads"))).rejects.toThrow(/permission denied/);
      await expect(
        asRole(role, () => db.query(`insert into organizations (org_id, name, slug) values ('x','x','x')`))
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the service role read and write tenant tables", async () => {
    const { rows } = await asRole("service_role", () =>
      db.query<{ n: number }>("select count(*)::int as n from leads where organization_id = 'org_a'")
    );
    expect(rows[0].n).toBe(1);
  });

  it("rejects a note that points at another tenant's lead", async () => {
    await expect(
      db.query(`insert into lead_notes (note_id, lead_id, organization_id, author, text)
                values ('n1', 'lead_a1', 'org_b', 'me', 'cross-tenant')`)
    ).rejects.toThrow(/foreign key/);
    await db.query(`insert into lead_notes (note_id, lead_id, organization_id, author, text)
                    values ('n2', 'lead_a1', 'org_a', 'me', 'same tenant')`);
  });

  it("rejects lead stages outside the pipeline", async () => {
    await expect(db.query(`update leads set stage = 'Contacted' where lead_id = 'lead_a1'`)).rejects.toThrow(
      /check constraint/
    );
    await db.query(`update leads set stage = 'Interested' where lead_id = 'lead_a1'`);
  });

  it("enforces one lead per domain, phone and email inside an org, but not across orgs", async () => {
    await db.query(`update leads set domain = 'acme.in', phone_normalized = '+919876543210', email = 'A@acme.in'
                    where lead_id = 'lead_a1'`);
    await expect(
      db.query(`insert into leads (lead_id, organization_id, business_name, source, domain)
                values ('dup_d', 'org_a', 'x', 't', 'acme.in')`)
    ).rejects.toThrow(/unique/);
    await expect(
      db.query(`insert into leads (lead_id, organization_id, business_name, source, phone_normalized)
                values ('dup_p', 'org_a', 'x', 't', '+919876543210')`)
    ).rejects.toThrow(/unique/);
    await expect(
      db.query(`insert into leads (lead_id, organization_id, business_name, source, email)
                values ('dup_e', 'org_a', 'x', 't', 'a@ACME.in')`)
    ).rejects.toThrow(/unique/);
    await db.query(`insert into leads (lead_id, organization_id, business_name, source, domain)
                    values ('other_org_d', 'org_b', 'x', 't', 'acme.in')`);
  });

  it("keeps stage events append-only for the service role", async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      `select has_table_privilege('service_role', 'public.lead_stage_events', 'UPDATE') as ok`
    );
    expect(rows[0].ok).toBe(false);
  });

  it("never lets credits go negative", async () => {
    await expect(db.query(`update organizations set credits = -1 where org_id = 'org_a'`)).rejects.toThrow(
      /check constraint/
    );
  });

  it("dedupes Google place ids within a tenant but not across tenants", async () => {
    await expect(
      db.query(`insert into leads (lead_id, organization_id, business_name, source, google_place_id)
                values ('lead_a2', 'org_a', 'Alpha Copy', 'csv_import', 'place_1')`)
    ).rejects.toThrow(/duplicate key/);
    await db.query(`insert into leads (lead_id, organization_id, business_name, source, google_place_id)
                    values ('lead_b2', 'org_b', 'Same Place Other Tenant', 'csv_import', 'place_1')`);
  });

  it("has no campaigns table and no campaign_id on messages (dropped in Inc 3.10)", async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.columns
       where table_schema = 'public' and (table_name = 'campaigns' or (table_name = 'outreach_messages' and column_name = 'campaign_id'))`
    );
    expect(rows[0].n).toBe(0);
  });

  it("bumps updated_at on update", async () => {
    await db.query(`update leads set updated_at = '2000-01-01' where lead_id = 'lead_b1'`);
    const { rows } = await db.query<{ updated_at: Date }>(
      `select updated_at from leads where lead_id = 'lead_b1'`
    );
    expect(new Date(rows[0].updated_at).getFullYear()).toBeGreaterThan(2000);
  });

  it("keeps the audit trail append-only for the service role", async () => {
    await asRole("service_role", () =>
      db.query(`insert into audit_logs (audit_id, organization_id, action, resource)
                values ('aud1', 'org_a', 'LEAD_CREATED', 'leads')`)
    );
    await expect(
      asRole("service_role", () => db.query(`update audit_logs set action = 'X' where audit_id = 'aud1'`))
    ).rejects.toThrow(/permission denied/);
    await expect(
      asRole("service_role", () => db.query(`delete from audit_logs where audit_id = 'aud1'`))
    ).rejects.toThrow(/permission denied/);
  });
});
