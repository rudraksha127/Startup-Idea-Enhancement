# AgencyOS — Engineering State (recoverable)

> Read this first when resuming work. Update it after every commit.

**Last updated:** 4 Dec 2026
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
| D-outreach | AgencyOS has no send path. Draft → submit → owner/admin approves → the founder sends from their own email/WhatsApp (mailto / wa.me link) → marks it sent → logs replies. The opt-out list is checked at every forward step | Inc 3.8 |
| D-source | No Google Maps scraping. The official Places API (New) only | AGENTS.md rule 6 |
| D-campaigns | Campaigns dropped: no table, no API. Outreach is tracked per message; analytics come from message rows | Founder, 4 Dec 2026 |
| D-places-storage | "Add as lead" from Map Explorer stores only Google's place ID, the name, the business type and the city. Phone, website and rating are not copied from Google; the founder checks the Google listing and types them in. No live Place Details lookups | Founder, 4 Dec 2026 (Maps Platform terms §3.2.3) |
| D-discovery | Daily discovery runs inside the Express API: saved searches, about 60 businesses a day (3 searches × 20; adjustable 1–20 searches), each new business audited and scored automatically, one Telegram summary a day. Google's website, rating and review count are used in memory only; what is stored is our own audit and score with bucketed reasons. Nobody is contacted | Founder, 4 Dec 2026 |
| D-discovery-osm | Google billing needs a card the founder does not have, so OpenStreetMap (public Overpass API, free, no key) is a second discovery source and the default for new searches. Its open data (name, type, address, website, phone, email) is stored with attribution "© OpenStreetMap contributors (ODbL)"; no credit is used. Google stays selectable per search for when billing exists | Founder, 4 Dec 2026 ("openstreet") |
| D-contacts | Contact details for discovered leads come from what the business publishes on its own website (found during the audit visit), stored with source page and date. Nothing guessed; leads without a website stay manual (built in Inc 4b: home page + one same-site contact page; OpenStreetMap listing contacts also recorded with their source) | Founder, 4 Dec 2026 |
| D-outreach-playbook | Cold first-touch outreach: the founder approves an outreach playbook once (sender, audience rules, templates, follow-ups, daily limit); after that sending runs within its limits and pauses itself on bounce/complaint/provider problems. Supersedes the per-message approval of D-outreach for cold first-touch once built (Inc 4c/4d). Live sending only after the founder's explicit go-live | Founder, 4 Dec 2026 |

## Increment status
| Increment | Status | Evidence |
|---|---|---|
| 0 — foundation commit and state docs | DONE | `9dec964` (schema, config, 15 tests), `de92cd9` (docs) |
| 1 — critical security fixes | DONE (S1–S9) | `a26b435` S1, `7e0d374` S2, `24f3788` S3/S4, `6a77661` S5/S6, `9e54de0` S7, `7906123` S8, `4c71381` S9 — see [SECURITY_ASSESSMENT.md](SECURITY_ASSESSMENT.md) |
| 2 — real persistence | DONE (verified on PGlite; Supabase BLOCKED) | `adff2c9` SqlExecutor + fail-closed `DATABASE_URL`; `57adca8` orgs/users + atomic credits (S10); `c416f8b` leads; `c522972` clients/projects/invoices; `d3d952f` all remaining repositories, Catalyst + SDK + supabase-js removed; `f919cc5` durable Stripe webhook de-duplication |
| 3 — one API path from the UI | IN PROGRESS | `915595d` leads (stages, dedupe, notes, CSV, idempotent convert); `c0c495e` leads UI; `751ddbe` dashboard; `d33f8b1`/`861973e` clients, projects, billing; `019e568`/`29e97b1` settings, team invites, service packages, integrations; `ba809af` outreach workflow + opt-out list + analytics; Inc 3.9 Map Explorer live-only, agents honest, audits/search on Express, Mongo removed (this commit) |
| 4a — daily discovery + qualification | DONE (local; live Google/Telegram BLOCKED on keys) | Migration `20261205000001_discovery.sql`; `backend/src/modules/discovery/*`; `/discovery` page; `tests/unit/discovery.test.ts` (17 tests) |
| 4b — contact enrichment | DONE (tests + one live website check in the browser); inside a real discovery run UNVERIFIED (Overpass busy) | Migration `20261206000001_lead_contacts.sql`; `backend/src/modules/contacts/*`; lead page "Contacts" tab; `tests/unit/lead-contacts.test.ts` (10 tests) |
| 4a.1 — OpenStreetMap source | DONE (local, stubbed Overpass); live run UNVERIFIED: both public Overpass servers were at capacity during the check (runs recorded as skipped, retried every 10 min) | Migration `20261205000002_discovery_osm.sql`; `backend/src/integrations/overpass.ts`; `tests/unit/discovery-osm.test.ts` (11 tests); `tests/setup/no-local-env.ts` |
| E2E sweep — every page and button checked | DONE (local Express + PGlite + Next dev) | Rate limits per visitor/user (were shared by everyone behind the Next proxy); real notifications feed; lead Outreach tab; website builder without invented data; fake date-range picker removed; Playwright `tests/e2e/business-flow.e2e.ts` (5 flows) |
| 4c–4g — playbook, sending, replies, handoff, funnel dashboard | PENDING | Plan: re-plan of 4 Dec 2026 (below) |

## Last verified test run
4 Dec 2026, end-to-end sweep:
- `npx vitest run` → **40 files, 299/299 passed**, twice in a row (new: `tests/security/rate-limit-client-ip.test.ts` 4 tests, `tests/unit/notifications.test.ts` 2 tests). One earlier full run had 11 timeouts while the machine was also running the browser suite; the following three full runs were clean.
- `npx eslint frontend/src`, `npm run typecheck:all`, `npm run build:api`, `npm run build:frontend` → all exit 0
- Playwright, `BASE_URL=http://localhost:3000 npx playwright test -c tests/playwright.config.ts` against the local Next dev server + Express + PGlite → **5/5 passed**: sign up / sign out / wrong password refused / sign in; all 15 app pages open with no console errors; lead → duplicate refused → note → stages → convert (₹25,000) → client → project → invoice → paid → dashboard ₹25,000 → analytics; outreach draft → submit (bell shows it) → approve → "I sent it" (bell empty) → lead's Outreach tab shows Sent → opt-out blocks a new draft → removed; package, team invite link, workspace rename, discovery search add/pause/delete, scoring agent run, website builder from a lead + HTML download.
- The Playwright mode that starts its own servers (no `BASE_URL`) is UNVERIFIED: a second `next dev` cannot run while the preview server holds the same folder.
- `npm audit --omit=dev`: 1 high (zod 3.25.76, GHSA-mrhx-c7xc-m3w5, fixed in zod 4 — a major upgrade, not done).

4 Dec 2026, Inc 4b (contact enrichment):
- `npx vitest run` → **38 files, 293/293 passed** (10 new: link/text extraction, noise and no-reply addresses ignored, same-site contact page only, provenance stored, opt-outs never stored, empty lead fields filled with dedupe respected, no website → 400, unreachable → nothing stored, private redirect refused, tenant isolation, Google leads record the page path only, discovery stores OSM + website contacts and counts `withContacts`)
- `npx eslint frontend/src`, `npm run typecheck:all`, `npm run build:api` → exit 0; `npm run build:frontend` → exit 0 (before the final no-reply filter change, which touched backend only)
- Browser (local Express + PGlite, test account): lead page → Contacts → "Find contacts on their website" on a lead with website python.org read 2 pages (home, /about/help/) and stored 3 emails with their source page; the lead's empty email was filled. A real discovery run with contacts is still UNVERIFIED (Overpass busy).

4 Dec 2026, Inc 4a.1 (OpenStreetMap discovery source):
- `npx vitest run` → **37 files, 283/283 passed** (11 new: tag mapping and city area, query injection stripped, parsing of contacts/closed/unnamed/duplicates, open data stored with attribution, no credit and no Google call, 20 per day then continue next day, all servers busy → skipped and retried, failover to the second server, unknown city/400 → failed, OSM id dedupe per organization, source switch, "new today" and summary include OSM leads)
- Tests no longer read the developer's local `.env` (`tests/setup/no-local-env.ts` blanks its keys before the API loads), so no test can call Google, an AI provider, Resend or Stripe with real keys.
- `npx eslint frontend/src`, `npm run typecheck:all`, `npm run build:api`, `npm run build:frontend` → all exit 0
- Live (local API, real Overpass): overpass-api.de answered 502 "at capacity" and overpass.kumi.systems 504/timeouts; the run was recorded as `skipped` with a readable reason, as designed. A successful live OpenStreetMap run is still UNVERIFIED.

4 Dec 2026, Inc 4a (daily discovery):
- `npx vitest run` → **36 files, 272/272 passed** (17 new discovery tests: minimal storage, one run per search per day incl. concurrency, skipped/retry without key, no credits, refund on Google failure, audits stored/unreachable not, bucketed reasons, one Telegram summary a day, no-op without token, signed wake-up webhook, RBAC, tenant isolation, "new today" filter)
- `npx eslint frontend/src`, `npm run typecheck:all`, `npm run build:api`, `npm run build:frontend` → all exit 0
- Browser (local Express + PGlite): `/discovery` adds a saved search; "Run today's searches now" without a Places key records a `skipped` run with the reason; `/leads?new=today` opens with the filter on (0 leads, correct). Live Google and Telegram calls: BLOCKED (no keys).

Earlier:
4 Dec 2026, Inc 3.9 (Map Explorer, agents, audits/search, Mongo removal):
- `npx vitest run` → **35 files, 255/255 passed** (after dropping campaigns, Inc 3.10)
- `npx eslint frontend/src` → exit 0; `npm run typecheck:all` → exit 0
- `npm run build:api` and `npm run build:frontend` → exit 0
- Browser (local Express + PGlite, test account): Map Explorer shows "Business search is off: no Google Places API key" and the API returns 503 `PLACES_NOT_CONFIGURED` (no sample results); lead scoring agent ran and stored its run (no website +50, rating +25, review count listed as unknown); Audits page lists leads with websites, and an unreachable site stored nothing; header search found the lead.

Still to do in Increment 3:
- Frontend leftovers not used by any page: `lib/audit/website-audit-engine.ts` (has PageSpeed Insights support the Express engine lacks: port it, then delete), `lib/ai/llm-gateway.ts` (move to Express in Increment 8), `components/maps/LiveInteractiveMap.tsx` (no longer used by Map Explorer). Their tests still run.
- `tests/e2e/agencyos.spec.ts` still targets the removed demo account; it is excluded by `testMatch` and can be deleted (founder to confirm). `frontend/src/lib/providers/index.ts` (mock providers) is imported nowhere.

## Blocked (needs the founder)
- **Supabase project and connection string** in the local `.env`. This is needed to verify against real Supabase. Until then, persistence is verified on PGlite only.
- **Google billing** (needs a card) for Google Places. Until then daily discovery uses OpenStreetMap only; Map Explorer business search stays off. AI keys (Gemini, Claude, OpenAI) are not connected yet; agents use fixed rules only.
- **Where Express is hosted** (today: Catalyst AppSail via `catalyst.json`). Nothing is deployed without approval. If the host sleeps idle apps, set up a morning call to the signed `POST /api/v1/n8n/webhook/discovery-tick` (n8n schedule or host cron).
- **Telegram bot** (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) for the daily summary.
- **Sending domain and email provider** (getkodaro.com not bought yet) before any outreach can be sent; then 2–3 weeks of inbox warm-up.

## Next concrete action
Increment 4c: the outreach playbook (D-outreach-playbook), approved once by the founder. Then 4d send path (dry-run until go-live), 4e replies/follow-ups, 4f founder handoff, 4g acquisition dashboard. Funnel math and capacity limits: [MONTHLY_30_40_100_CLIENT_FUNNEL_MODEL.md](MONTHLY_30_40_100_CLIENT_FUNNEL_MODEL.md), [DELIVERY_CAPACITY_ASSESSMENT.md](DELIVERY_CAPACITY_ASSESSMENT.md).

Local run without Supabase: set `DATABASE_URL=pglite:./.data/agencyos` in `backend/.env` (the migrations are applied automatically).

## Do not
- Commit `apps/`: it is untracked build leftovers. The real lead-engine source is on branch `claude/agency-os-evaluation-7ea4c8`.
- Commit `frontend/next-env.d.ts` changes, `.env*` files or secrets.
- Push, open a PR, deploy or send anything without explicit approval.
