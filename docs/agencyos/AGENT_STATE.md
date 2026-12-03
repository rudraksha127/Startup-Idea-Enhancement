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
| 0 — foundation commit and state docs | IN PROGRESS | `9dec964` (schema, config, 15 tests) |
| 1 — critical security fixes | PENDING | — |
| 2 — real persistence | PENDING | — |
| 3 — one API path from the UI | PENDING | — |
| 4 — discover → convert slice | PENDING | — |

## Last verified test run
3 Dec 2026, on `9dec964`:
- `npm run typecheck:all` → exit 0
- `npx eslint frontend/src` → exit 0
- `npx vitest run` → **22 files, 107/107 passed**

## Blocked (needs the founder)
- **Supabase project and connection string** in the local `.env`. This is needed to verify against real Supabase. Until then, persistence is verified on PGlite only.
- **API keys** for Google Places, Gemini, Claude and OpenAI. Until then, sample mode is shown and clearly labelled.
- **Where Express is hosted** (today: Catalyst AppSail via `catalyst.json`). Nothing is deployed without approval.

## Next concrete action
Increment 1, item 1: the Stripe webhook raw-body signature bypass (`backend/src/modules/billing/billing.controller.ts:45`, `billing.service.ts:166`).

## Do not
- Commit `apps/`: it is untracked build leftovers. The real lead-engine source is on branch `claude/agency-os-evaluation-7ea4c8`.
- Commit `frontend/next-env.d.ts` changes, `.env*` files or secrets.
- Push, open a PR, deploy or send anything without explicit approval.
