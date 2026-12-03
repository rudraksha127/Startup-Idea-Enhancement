# AgencyOS — Security Assessment

**Baseline:** `e28d1b1`. Severity uses the impact on a single-founder business system.
**Status values:** OPEN, FIXED (followed by the commit), ACCEPTED.

| ID | Severity | Finding | Evidence | Fix (plan) | Status |
|---|---|---|---|---|---|
| S1 | Critical | **The Stripe webhook can be forged.** The signature is only checked `if (rawBody)`, and the raw body is never passed in. With no secret configured, the check is skipped. The invoice lookup has no org scope. An attacker can mark any invoice Paid | `billing.controller.ts:45`, `billing.service.ts:119-122,166,196`. The test passes with `v1=mock_signature_test` | Inc 1.1 | FIXED `a26b435` |
| S2 | Critical | **A hardcoded founder login** (`founder@agencyos.com` / `password123`) exists in the Next login route | `frontend/src/app/api/auth/login/route.ts:91` | Inc 1.2 | FIXED `7e0d374` |
| S3 | High | **n8n webhooks:**<br>• accept everything when `N8N_WEBHOOK_SECRET` isn't set outside production<br>• compute the HMAC over re-serialised JSON instead of the raw body<br>• have no replay protection<br>• look up leads across tenants<br>• write into an auto-created demo org | `n8n.controller.ts:6-43`, `n8n.service.ts:58-64,144-148`, `common/resolve-org.ts:9-28` | Inc 1.3 | FIXED `24f3788` |
| S4 | High | **Path injection** through `/n8n/trigger/:workflow`. An authenticated caller can make an arbitrary n8n call with an arbitrary payload, and no approval or suppression gate applies | `n8n.service.ts:182-226` | Inc 1.3 | FIXED `24f3788` |
| S5 | High | **Repository `update`/`delete` ignore `orgId`** | `leads.repository.ts:59-65` and the other repositories | Inc 1.4 / 2 | FIXED `6a77661` |
| S6 | High | **Mass assignment:** a request body can overwrite `organizationId`, `totalValue` and similar fields | `clients.service`, `projects.service`, `campaigns.service` update methods | Inc 1.4 | FIXED `6a77661` |
| S7 | High | **No RBAC.** Any member can promote anyone to Founder, remove members, rename the org or approve agent runs | `teams.service.ts:91-120`, `agents.controller.ts:43-48` | Inc 1.5 | FIXED `9e54de0` |
| S8 | High | **SSRF gaps in the audit engine:**<br>• DNS is never resolved, so rebinding and public names that point at private IPs get through<br>• `::ffff:` mapped IPv4 isn't blocked<br>• the whole body is read before it is capped | `website-audit-engine.ts:20-79,115-138` | Inc 1.6 | FIXED `7906123` |
| S9 | High | **`approveRun` is a stub.** It returns COMPLETED without executing anything, with no org or role check | `agent-orchestrator.ts:265-278` | Inc 1.7 | FIXED `4c71381` |
| S10 | Medium | **Credits:** the lock only works within a single process. Credits are deducted before validation and never refunded. A missing org gets a free run | `agent-orchestrator.ts:50-66,153-164` | Inc 2 | FIXED `57adca8` |
| S11 | Medium | **Hardcoded compliance flags** (`traiOptOutHonored: true` and similar) misreport the system's real state | `settings.service.ts:15-30`, `integrations.service.ts:202-208` | Inc 3 | OPEN |
| S12 | Medium | **Dev JWT fallback secrets** are committed on both sides. Production refuses to start without `JWT_SECRET` on the Express side; this is not verified for Next | `backend/src/config/env.ts:25-31`, `frontend/src/lib/auth/edge-jwt.ts:12` | Inc 1.2 | OPEN |
| S13 | Low | **The Gemini API key is sent in the URL query string**, so it can end up in proxy logs | `llm-gateway.ts:35` | Inc 8 | OPEN |
| S14 | Low | **`npm audit` doesn't block CI** (`continue-on-error`) | `.github/workflows/ci.yml:145` | Inc 9 | OPEN |
