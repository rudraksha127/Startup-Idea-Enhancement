# AgencyOS — Feature Completeness Matrix

**Status key:**
- **VERIFIED:** tested, with evidence.
- **IMPLEMENTED:** the code exists, but it hasn't been fully verified.
- **PARTIAL:** some of it works; important gaps remain.
- **MOCKED:** relies on simulated or sample behaviour.
- **BLOCKED:** needs a dependency, credential or decision we don't have yet.
- **MISSING:** not built.

**Baseline:** `e28d1b1` + `9dec964`, as of 3 Dec 2026. Update a row only when there is new evidence.

| # | Capability | Status | Evidence / gap |
|---|---|---|---|
| 1 | Persistent business data | **MOCKED** | Express reads from memory (`catalyst.client.ts`). The Next routes write to Mongo, or return nothing when Mongo isn't there. The Supabase schema exists and passes its tests (`tests/db/platform-schema.test.ts`), but no repository uses it yet |
| 2 | Authentication | PARTIAL | Real bcrypt and JWT logins. But there is a hardcoded founder login on the Next side, and Next mints a second set of tokens |
| 3 | Authorization / RBAC | MISSING | No role checks anywhere in Express |
| 4 | Tenant isolation | PARTIAL | Services check the organisation before acting. Repository update/delete don't filter by it, and the n8n webhooks work across tenants |
| 5 | Market intelligence / niche research | MOCKED | The market-research agent returns canned results |
| 6 | Prospect discovery (Places API) | PARTIAL | Uses the official API (New). Ratings it doesn't get are filled with invented values. Live use is BLOCKED until there's a key |
| 7 | Normalisation and dedupe | MISSING (in the platform) | Exists and is tested on the lead-engine branch; not ported yet |
| 8 | Lead qualification with reasons | PARTIAL | There is a scoring formula, but no stored explanation and no separation of facts from predictions |
| 9 | Website audit | PARTIAL | Real fetch, but crude scores. Has SSRF gaps (DNS, IPv6-mapped addresses). The agent version returns fixed scores |
| 10 | Lead management / pipeline | PARTIAL | Basic CRUD works. The stage vocabularies disagree between layers, and no transition rules are enforced |
| 11 | Outreach drafting | IMPLEMENTED (4 Dec) | Drafts from a real lead with placeholders filled deterministically; recipient taken from the lead and validated. The outreach-strategy agent is still a template |
| 12 | Approval before send | VERIFIED (4 Dec) | Outreach messages need owner/admin approval (conditional update, audit-logged); tests + browser. Agent-run approval fixed in S9 |
| 13 | Real sending | MISSING (by decision D-outreach) | No send path. The founder sends approved messages from their own email/WhatsApp and marks them sent; `/send` returns 501 |
| 14 | Suppression / opt-out | VERIFIED (4 Dec) | `suppressions` table; normalised email/phone; checked on draft, submit, approve and mark-sent; opt-out wording in a logged reply adds the sender automatically |
| 15 | Reply classification | PARTIAL | Replies are pasted in by hand and classified by the founder; opt-out wording is detected deterministically. No inbox ingest |
| 16 | Lead → client conversion | PARTIAL | Works, but it isn't idempotent or transactional |
| 17 | Client onboarding / requirements | MOCKED | The agent returns a static checklist |
| 18 | Projects / tasks | PARTIAL | Project CRUD has mass-assignment holes. The tasks table isn't used |
| 19 | Proposals | PARTIAL | A price map exists; no stored workflow |
| 20 | Billing / invoices | PARTIAL | Invoice CRUD works. The Stripe webhook can be forged and checkout is fake |
| 21 | Business analytics | VERIFIED (4 Dec) | Computed in SQL from leads, stage events, messages, replies, invoices and projects for 30d/90d/12m/all; null rates when there is nothing to divide; no MRR/ARR |
| 22 | AI organisation (agents) | MOCKED | 13 specialist definitions: 3 contain real logic, 9 return canned output. The LLM gateway is dead code |
| 23 | Workflow automation (n8n) | PARTIAL | Workflow JSON and a validator exist. Webhook security has gaps; the trigger on the Next side is fake |
| 24 | Alerts (Telegram) | MISSING | Decided (D5), not built |
| 25 | CI quality gates | PARTIAL | Typecheck, tests, build and lint run. No e2e tests, and the audit step doesn't block |
