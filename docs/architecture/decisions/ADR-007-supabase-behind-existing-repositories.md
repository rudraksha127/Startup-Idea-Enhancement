# ADR-007: Supabase (Postgres) Behind the Existing Repositories

**Status:** Accepted (founder decision, 3 December 2026)
**Supersedes:** the persistence parts of ADR-004 (MongoDB) and ADR-005 (Zoho Catalyst DataStore). It also supersedes ADR-006 on branch `claude/agency-os-evaluation-7ea4c8`, which proposed a separate lean app.
**Context branch:** `claude/platform-baseline`, cut from `agent/antigravity/phase-4-live-map-and-analytics` at e28d1b1

## Context

The founder decided to build everything inside the existing AgencyOS platform rather than a separate app. Before adding features, we ran a read-only audit of the phase-4 baseline. The build, typecheck, lint and 92/92 Vitest tests all pass, but persistence is not trustworthy:

1. **Catalyst adapter is effectively in-memory.**
   - `find`, `findOne`, `count` and `deleteRow` only touch an in-process `Map`.
   - Failed live inserts fall back to memory and still return success.
   - Failed live updates are only logged as warnings.
   - Data disappears on restart, and a failed write still reports success.
2. **Three competing stores.**
   - 35 of 44 Next route handlers first call Express, using a hardcoded default AppSail URL.
   - If that fails they fall back to MongoDB, and when Mongo is unavailable they return empty results.
3. **Repository-level tenant scoping is incomplete.**
   - `LeadsRepository.update` and `LeadsRepository.delete` accept `orgId` but ignore it.
   - Services usually pre-check ownership, but there is no second layer of protection.

Scope of the existing data layer:
- 10 repository files (about 480 lines) in `backend/src/repositories/`.
- 18 tables: Organizations, Users, Leads, LeadAudits, LeadNotes, Campaigns, OutreachMessages, Replies, Meetings, Proposals, Clients, Projects, Tasks, Templates, Invoices, AgentConfigs, AgentExecutions, AuditLogs.
- Their record types live in `catalyst.types.ts`.
- 4 non-repository files use `catalystClient` directly: `config/db.ts`, `dashboard.service.ts`, `health.routes.ts` and `integrations.service.ts`.

## Decision

Replace the storage behind the existing repository files with **Supabase Postgres**. The repository method signatures, the services and the UI stay as they are.

- **Schema:** SQL migrations under `supabase/migrations/`, one table per current record type. Every row carries `organization_id`, enforced by RLS plus a foreign key.
- **Tenant scoping in every repository:** each `update` and `delete` includes `organization_id` in its `WHERE` clause. Callers that must work across tenants (webhooks) use explicitly named methods.
- **No silent fallbacks:**
  - Remove the Catalyst in-memory store.
  - Remove the Next-route MongoDB fallback and the hardcoded AppSail URL.
  - A failed read or write throws, and the API returns an error.
  - Tests use an explicit in-memory repository that cannot be selected in production, following the same guard as the lead-engine `env.ts`.
- **Port tested logic** from `apps/lead-engine`:
  - lead normalisation and dedupe (unique indexes plus `DedupeIndex`)
  - CSV import
  - stage-transition rules
- **Secrets** are read only through the validated env schema; `.env.example` lists the names only.
- **Rollout in small, independently tested steps:** schema → Supabase client and env → one repository at a time with its tests → remove Catalyst and Mongo.

## Consequences

- **Positive:**
  - Durable data.
  - One store instead of three.
  - Database-enforced tenant isolation.
  - Free tier fits the ₹1–5k/month budget.
  - Standard SQL makes the later analytics (M4) straightforward.
- **Negative:**
  - The Zoho Catalyst deployment path (ADR-005) loses its datastore role.
  - Existing Catalyst or Mongo data, if any, is not migrated. We believe nothing in production needs migrating, but this is **UNVERIFIED** and must be confirmed with the founder. Removing the adapter *code* (3 Dec 2026) deletes no data: anything already in a live Catalyst DataStore is still there, and the adapter is recoverable from git history.
- **API layer (decided 3 December 2026): keep Express as the single API.**
  - The Next route handlers lose their duplicate MongoDB logic and become thin, authenticated pass-throughs to Express.
  - `NEXT_PUBLIC_API_URL` becomes required. No hardcoded default AppSail URL.
  - Reasons: the tested business logic already lives in Express, and the SSRF-safe audit engine needs full Node.js, which the Cloudflare Workers runtime only partly supports.
  - The cost is one extra service to host.

## Amendment — 3 December 2026: driver and test database

- **Driver:** the API talks to Supabase Postgres with `pg` over the connection-pooler URL (`DATABASE_URL`), behind a small `SqlExecutor` interface, not through supabase-js/PostgREST. Reason: lead conversion needs transactions, credits need a conditional `UPDATE … WHERE credits >= n RETURNING`, and dedupe needs `ON CONFLICT`, none of which PostgREST offers without stored procedures. The unused supabase-js client was removed.
- **Tests and local development** run the same SQL on PGlite (Postgres compiled to WASM) with the Supabase migrations applied automatically. This replaces the "explicit in-memory repository" above; PGlite is refused when `NODE_ENV=production`.
- **Fail closed:** the API refuses to start without `DATABASE_URL` (except under `NODE_ENV=test`).
- **Status:** all repositories run on SQL; the Catalyst store and SDK are removed. Verified on PGlite only. Verification against a real Supabase project is **BLOCKED** on the founder providing a project and connection string.

