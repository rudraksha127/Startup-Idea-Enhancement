# AgencyOS — Testing and Readiness

## Gates that run today (CI: `.github/workflows/ci.yml`)

| Gate | Command | Blocking? | Last local result |
|---|---|---|---|
| Typecheck (frontend and API) | `npm run typecheck:all` | yes | exit 0 (3 Dec 2026, `9dec964`) |
| Unit, contract and DB tests | `npx vitest run` | yes | 22 files, 107/107 passed |
| n8n workflow validation | `npm run n8n:validate` | yes | not run locally this session |
| Lint | `npx eslint frontend/src` | yes | exit 0 |
| Build | `npm run build` + `npm run build:api` | yes | `next build frontend` OK on the baseline |
| Dependency audit | `npm audit --audit-level=high` | **no** (`continue-on-error`) | — |
| E2E (Playwright) | `npm run test:e2e` | **not in CI** | not run |

## Known coverage gaps (verified)

- **Backend module tests:** clients, projects, dashboard values, conversion duplicates, the `approveRun` stub, SSRF via DNS or IPv6-mapped addresses, webhook raw-body verification and RBAC have **no tests**.
- **Tests that don't touch the backend:** `tests/contract`, `tests/n8n`, `tests/unit/auth`, `security-auth` and `validations` exercise frontend libraries or JSON files, not the Express modules.
- **A test that asserts the vulnerable behaviour:** `tests/unit/stripe-webhook.test.ts` passes with a fake signature. It will be rewritten in Increment 1.1.

## Readiness by workflow

| Workflow | Readiness |
|---|---|
| W1 discover → convert | NOT READY (persistence is MOCKED) |
| W2 outreach | NOT READY (suppression and approval are MISSING) |
| W3 delivery | NOT READY |
| W4 agent approvals | NOT READY (stub) |

No production-readiness claim can be made until Increments 1–4 meet their acceptance criteria.
