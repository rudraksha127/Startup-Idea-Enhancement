# AgencyOS — Implementation Roadmap

**Ordering principle:** foundations before features. Increments are delivered one at a time, as one commit each, with their tests.

| Inc | Goal | Acceptance (evidence required) |
|---|---|---|
| 0 | Checkpoint plus state docs | Supabase foundation committed (`9dec964`); `docs/agencyos/*` created |
| 1 | Close the critical security holes S1–S9 | Each fix has a test that failed before the fix and passes after it. Required cases:<br>• a forged Stripe webhook returns 400<br>• n8n with no secret returns 503<br>• cross-tenant updates return not-found<br>• a private DNS target is blocked<br>• a double approval runs once<br>• a non-admin gets 403 |
| 2 | Real persistence: `pg` + a `SqlExecutor` behind the 10 repositories; delete Catalyst | Repository conformance tests pass on PGlite. Data survives an API restart. Credits are decremented atomically and refunded on failure. The server refuses to start without `DATABASE_URL` |
| 3 | One API path: every Next route becomes a thin proxy to Express; Mongo and the fixtures are deleted; mock charts are removed | No `mongoose` import is left. The proxy keeps upstream status codes. The UI shows real data or honest empty states. Buttons that only showed a toast are disabled and labelled |
| 4 | Slice 1: discover → audit → qualify → pipeline → convert | A browser-verified journey: search → add → duplicate rejected → audit → stage moves → converting twice creates one client → data survives a restart |
| 5 | Outreach: suppression, approval queue, dry-run send log; Telegram alerts | Suppressed contacts can't be queued. Nothing sends without approval |
| 6 | Client onboarding → requirements → project → tasks | Sales context is visible on the project |
| 7 | Analytics from real tables | Every chart can be traced to a SQL query |
| 8 | AI organisation: agent contracts, multi-provider LLM gateway, cost persisted | Each agent has a contract and evaluation tests; no canned output |
| 9 | Quality gates: Playwright in CI, blocking audit, accessibility | CI runs the e2e tests against Express + PGlite |

**Blocked items** are listed in [AGENT_STATE.md](AGENT_STATE.md).
