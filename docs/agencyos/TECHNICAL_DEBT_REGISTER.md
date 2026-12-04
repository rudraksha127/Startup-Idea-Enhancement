# AgencyOS — Technical Debt Register

Security items are tracked separately in [SECURITY_ASSESSMENT.md](SECURITY_ASSESSMENT.md).

| ID | Debt | Evidence | Consequence | Resolution | Status |
|---|---|---|---|---|---|
| T1 | Three disconnected stores: the in-memory Catalyst adapter, MongoDB, and the `DEFAULT_*` fixtures | `catalyst.client.ts`, 35 Next routes calling `connectToDatabase` | Data is lost on restart, and different screens show different "truths" | Inc 2 + 3 | FIXED — Express on Postgres (Inc 2); Mongo models, routes, seeds and the mongoose dependency removed, every Next data route proxies Express (Inc 3.9) |
| T2 | Domain logic is duplicated in Next: Mongo CRUD, a second audit engine, a second LLM gateway | `frontend/src/app/api/**`, `frontend/src/lib/audit`, `frontend/src/lib/ai` | Bugs have to be fixed twice, and the two copies drift apart | Inc 3 | PARTIAL — Mongo CRUD gone; the unused audit engine and LLM gateway copies remain (T12) |
| T3 | The lead status/stage vocabulary differs across layers | `catalyst.types.ts:41` vs `lead.validator.ts:23` vs UI | Statuses and IDs show as undefined when the data comes from Express | Inc 4 | OPEN |
| T4 | Mock chart arrays are shown as if they were real analytics | `analytics/page.tsx:51-236`, `billing/page.tsx:37-92` | Decisions get made on fake numbers | Inc 3 / 7 | OPEN |
| T5 | Placeholder client IDs are invented on the server (`cli_${Date.now()}`) | `projects.service.ts:17`, `billing.service.ts:12,49`, `templates.service.ts:74` | Orphan projects and invoices; the client foreign keys can't be enforced | Inc 2 / 6 | OPEN |
| T6 | 9 of the 13 agent definitions return canned output; the LLM gateway is dead code | `definitions/index.ts`, `llm-gateway.ts` | The "AI organisation" only shows activity; it does no real work | Inc 8 | OPEN |
| T7 | A built bundle `backend/app.js` is committed | repo root `backend/app.js` | Stale code, and noisy diffs | Inc 9 | OPEN |
| T8 | Docs are stale. They claim Next 15, Express 4, a 50/50 test run, and "everything complete" | `docs/execution/CURRENT_STATUS.md`, `docs/planning/BACKLOG.md` | Planning starts from false premises | Superseded by `docs/agencyos/*` | OPEN |
| T9 | Playwright isn't in CI, and `tests/e2e` is never run (`testDir` points at `./browser`) | `tests/playwright.config.ts`, `ci.yml` | User journeys are never verified | Inc 9 | OPEN |
| T10 | The docs named the n8n secret `N8N_WEBHOOK_HMAC_SECRET`, the code uses `N8N_WEBHOOK_SECRET`, and no example file listed it | docs/operations, n8n.controller.ts | The secret gets misconfigured | Inc 1.3: docs renamed, added to `backend/.env.example` | FIXED |
| T11 | Leads are filtered in memory over as many as 10,000 rows | `leads.service.ts:27` | Slow, and the results are wrong once that limit is passed | Inc 2 (SQL filters) | OPEN |
| T12 | Frontend copies no page uses: `lib/audit/website-audit-engine.ts` (only it has PageSpeed Insights support), `lib/ai/llm-gateway.ts`, `components/maps/LiveInteractiveMap.tsx` | `frontend/src/lib/*`, `components/maps` | Two audit engines can drift; PSI support is unreachable | Port PSI to the Express engine (Inc 4) and the gateway to Express (Inc 8), then delete | OPEN |
| T13 | Notifications are an empty in-memory list in the Next process, shared by every organization | `frontend/src/app/api/notifications/route.ts` | The bell never shows anything; any future write would leak across tenants | Real per-org feed or remove | OPEN |
| T14 | The marketing landing page shows invented figures and partner logos | `frontend/src/app/page.tsx` | Misleading to prospects | Replace with true statements | FIXED (4 Dec): figures, logos, the generated dashboard image and claims of automatic outreach removed; copy describes what the product does; workflow cards are labelled as an example |
| T15 | Deleting a lead leaves its outreach messages (and other lead-linked rows without a foreign key) behind; they show with no business name | `outreach_messages.lead_id` and similar have no FK (platform schema note) | Orphan rows in Outreach and analytics | Add FKs with `on delete cascade`, or block deleting leads that have messages | OPEN |
