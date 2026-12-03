# AgencyOS — Engineering State (recoverable)

> Read this first when resuming work. Update it after every commit.

**Last updated:** 3 Dec 2026
**Branch:** `claude/platform-baseline`, cut from `agent/antigravity/phase-4-live-map-and-analytics` at `e28d1b1`. Nothing has been pushed.

## Current objective
Turn the existing AgencyOS into a working revenue engine. The order of work is:
- foundations first (security, real persistence, one API path);
- then vertical slices, starting with **discover → audit → qualify → pipeline → convert**.

The plan is in [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md).

## Locked decisions
| # | Decision | Record |
|---|---|---|
| D-data | Supabase Postgres behind the existing Express repositories. The founder re-confirmed this over the directive's Catalyst clause | [ADR-007](../architecture/decisions/ADR-007-supabase-behind-existing-repositories.md) |
| D-api | Express is the single API. The Next route handlers become thin proxies | ADR-007 |
| D-driver | `pg` with SQL behind a `SqlExecutor` interface, not supabase-js/PostgREST. Reason: we need transactions, conditional updates and `ON CONFLICT`. PGlite runs the same SQL in tests | Plan, Increment 2 |
| D-stages | Sales stages: Prospect → Qualified → Interested → Meeting → Requirements → Proposal → Negotiation → Won/Lost | Founder directive §6F |
| D-outbound | No real sends without the founder's approval. Outbound defaults to dry-run (AGENTS.md rule 5) | AGENTS.md |
| D-source | No Google Maps scraping. The official Places API (New) only | AGENTS.md rule 6 |

## Increment status
| Increment | Status | Evidence |
|---|---|---|
| 0 — foundation commit and state docs | DONE | `9dec964` (schema, config, 15 tests), `de92cd9` (docs) |
| 1 — critical security fixes | DONE (S1–S9) | `a26b435` S1, `7e0d374` S2, `24f3788` S3/S4, `6a77661` S5/S6, `9e54de0` S7, `7906123` S8, `4c71381` S9 — see [SECURITY_ASSESSMENT.md](SECURITY_ASSESSMENT.md) |
| 2 — real persistence | DONE (verified on PGlite; Supabase BLOCKED) | `adff2c9` SqlExecutor + fail-closed `DATABASE_URL`; `57adca8` orgs/users + atomic credits (S10); `c416f8b` leads; `c522972` clients/projects/invoices; `d3d952f` all remaining repositories, Catalyst + SDK + supabase-js removed; `f919cc5` durable Stripe webhook de-duplication |
| 3 — one API path from the UI | PENDING | — |
| 4 — discover → convert slice | PENDING | — |

## Last verified test run
3 Dec 2026, on `f919cc5`:
- `npm run typecheck:all` → exit 0
- `npx eslint frontend/src` → exit 0
- `npx vitest run` → **28 files, 208/208 passed**
- `npm run build:api` → exit 0
- Restart check: API on `DATABASE_URL=pglite:<dir>` → register 201 → restart → login 200 (data survived)
- API started with no `DATABASE_URL` (NODE_ENV=development) → refuses to start with a clear `DatabaseConfigError`

Known leftovers from Increment 1 (tracked, not forgotten):
- Playwright specs in `tests/browser` and `tests/e2e` still log in with the removed demo account; they are not run in CI. Fixed in Increment 9.
- Mongo seed files still contain a demo password; deleted with Mongo in Increment 3.
- Fabricated data removed so far on the Express side: starter invoice, template ratings/usage counts, template fallback, template progress/budget. The Next routes and UI still show mock data until Increment 3.

## Blocked (needs the founder)
- **Supabase project and connection string** in the local `.env`. This is needed to verify against real Supabase. Until then, persistence is verified on PGlite only.
- **API keys** for Google Places, Gemini, Claude and OpenAI. Until then, sample mode is shown and clearly labelled.
- **Where Express is hosted** (today: Catalyst AppSail via `catalyst.json`). Nothing is deployed without approval.

## Next concrete action
Increment 3: make every Next route a thin `proxyToExpress` pass-through (helper in `frontend/src/lib/api/express-proxy.ts`), add the Express endpoints the UI still lacks, then delete Mongo and the mock arrays. Start with the leads screens, since Increment 4's slice runs through them.

Local run without Supabase: set `DATABASE_URL=pglite:./.data/agencyos` in `backend/.env` (the migrations are applied automatically).

## Do not
- Commit `apps/`: it is untracked build leftovers. The real lead-engine source is on branch `claude/agency-os-evaluation-7ea4c8`.
- Commit `frontend/next-env.d.ts` changes, `.env*` files or secrets.
- Push, open a PR, deploy or send anything without explicit approval.
