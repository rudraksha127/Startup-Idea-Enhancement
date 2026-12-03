# AgencyOS — System Understanding (verified baseline)

**Baseline:** `e28d1b1` (phase-4), audited 3 Dec 2026 by reading the code and running the checks.

Every statement in this document is a **verified fact**, backed by a file reference. Inferences are marked *(inference)*.

## 1. Runtime topology as it really is

```
Browser ──fetch('/api/…', cookie agencyos_token)──▶ Next.js 16 route handlers (frontend/src/app/api, 44 routes)
   │                                                     │
   │   10 routes: try Express first, then Mongo           │  26 routes: Mongo only      8 routes: other
   │   on ANY non-OK response (401/404 included)          │  (mongoose)                 (env checks, Places API, in-memory)
   ▼                                                      ▼
Express 5 API (backend/, /api/v1/*, 16 modules) ──▶ catalystClient (in-process Map; the live SDK is only used for inserts)
```

- **The browser never calls Express directly.** There is no client API library; components call `fetch("/api/...")` inline.
- **Proxy defaults:**
  - The 10 proxying routes use `process.env.NEXT_PUBLIC_API_URL`, falling back to a hardcoded `*.catalystappsail.in` URL. Example: `frontend/src/app/api/leads/route.ts:23`.
  - `dashboard/activity` calls the wrong path (`/activities`), so it always falls back to Mongo.
  - `search` calls an Express route that does not exist.
- **Auth:**
  - Express signs a 7-day HS256 JWT; Next stores it in the `agencyos_token` httpOnly cookie.
  - Both sides share `JWT_SECRET`. Each has its own dev fallback secret (`backend/src/config/env.ts:25`, `frontend/src/lib/auth/edge-jwt.ts:12`).
  - Next can also mint its own tokens, for Mongo users and for a hardcoded founder account (`frontend/src/app/api/auth/login/route.ts:91`).
- **Persistence:**
  - Express reads only from in-memory Maps (`catalyst.client.ts:23, 255-286`).
  - Next writes to MongoDB when `MONGODB_URI` is set; otherwise it returns empty data or `DEFAULT_*` fixtures.
  - In effect there are **three disconnected stores**.
- **Deployment target:**
  - Next is built with OpenNext and runs on Cloudflare Workers (`wrangler.json`).
  - Express runs on Zoho Catalyst AppSail (`catalyst.json`, bundled into `backend/app.js`, which is committed).
- **n8n:**
  - 25 workflow JSONs. All 13 agent workflows POST to one shared endpoint, `/api/v1/n8n/webhook/lead-audit`.
  - No workflow signs its requests.
  - `npm run n8n:validate` runs in CI.

## 2. Backend modules (`backend/src/modules`)

| Module | Real behaviour | Mock / defect highlights |
|---|---|---|
| auth | bcrypt, JWT, rate limit, zod | Login silently creates a missing org |
| leads | CRUD, a real website audit (fetch-based), conversion | Conversion is not idempotent and not transactional (`leads.service.ts:156-201`) |
| maps | Official Places API (New) `searchText` and `autocomplete` | Invents rating 4.2 / 100 reviews; serves a sample directory when no key is set; `getPlaceDetails` is sample-only |
| agents | State machine, approval pause, single-process credit lock | `approveRun` is a stub (`agent-orchestrator.ts:265`); 9 of 13 agents return canned output |
| billing | Invoice CRUD | Stripe webhook forgeable; checkout is a fake URL; seeds a fake ₹85k invoice |
| n8n | Webhook ingest, trigger | Cross-tenant lookups, demo-org fallback, invented lead data, trigger path injection |
| campaigns | CRUD for campaigns and messages | Nothing sends; client-settable counters |
| clients / projects | CRUD | Mass assignment; invented contact defaults |
| dashboard / analytics | Real aggregation | Hardcoded trend, ROI, agent list; inconsistent MRR formulas |
| settings / integrations | Org name; env-key checks | Compliance flags hardcoded `true`; providers reported "CONNECTED" whether or not they are |
| teams | Org-scoped member operations | No RBAC; seeds a fake founder |
| templates | Global catalogue | An unknown id returns the first template |
| health | — | Reports the database as "connected" in mock mode |

## 3. Frontend pages (`frontend/src/app/(dashboard)`)

- **Live lists:** clients, projects, audits, invoices.
- **Partly mock:**
  - analytics: 21 const arrays;
  - billing charts;
  - ai-agents: performance, runs and tasks arrays;
  - leads: fallback counts such as 2847.
- **Static:** website-builder.
- **Toast-only actions:**
  - Map Explorer: saved searches, territories, export;
  - Outreach: launch campaign, sequences, compose;
  - Clients: notes;
  - Agents: deploy template.

**Lead status vocabularies disagree:**
- The UI, the Mongo model and the Express PATCH validator all use New/Contacted/Replied/Interested/Converted/Archived.
- The Express storage type uses New/Contacted/Qualified/Proposal/Converted/Disqualified.
- The UI reads `status`/`_id`, but Express returns `qualificationStatus`/`leadId`.

## 4. Reusable assets

- **Lead-engine logic**, on branch `claude/agency-os-evaluation-7ea4c8`, `apps/lead-engine/src/lib/leads/`:
  - `normalize.ts`, `dedupe.ts`, `stages.ts`, `csv.ts`, `service.ts`;
  - 33 tests;
  - zod-3 compatible.
- **Website audit engine** (`backend/src/modules/leads/website-audit-engine.ts`): real fetch, manual redirects, SSRF pre-checks (with gaps; see the security doc).
- **Scoring logic:**
  - lead-qualification formula (`definitions/index.ts:294-320`);
  - reply-classification keywords (`:393-426`);
  - proposal price map (`:503-525`).

## 5. Architecture assessment *(inference, from the facts above)*

**What has to happen first:**
- The product cannot hold business data today. Every workflow is blocked on persistence and on one API path.
- The duplicated domain logic in Next (Mongo routes, a second audit engine, a second LLM gateway) is the biggest maintainability risk. Removing it collapses the system to one path: UI → Next proxy → Express → Postgres.
- Several security defects let an unauthenticated caller change financial state: the forged Stripe webhook can mark an invoice Paid. These come before any new feature.
