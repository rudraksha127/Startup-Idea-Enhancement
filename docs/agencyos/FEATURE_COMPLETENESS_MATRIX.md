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
| 5 | Market intelligence / niche research | MISSING (4 Dec) | The market-research agent returned canned results; it is now listed as "Not built yet" and refuses to run (501) |
| 6a | Daily automatic discovery | IMPLEMENTED (4 Dec, Inc 4a) | Saved searches run once a day inside the API (restart-safe daily slot, credit per search, signed wake-up webhook); new businesses become Prospect leads with place ID, name, type and city only; tests with stubbed Google. Live use BLOCKED until a Places key is set. **OpenStreetMap source (4 Dec, Inc 4a.1):** free Overpass search, default for new searches; open data stored with ODbL attribution; up to 20 new leads per search per day; busy servers → retried. Tested with stubbed Overpass; live run UNVERIFIED (public servers at capacity during the check) |
| 6b | Contact enrichment (D-contacts) | IMPLEMENTED (4 Dec, Inc 4b) | `lead_contacts` with source page and date. From the business's own site (home page + one same-site contact page via the SSRF-guarded fetch): `mailto:`, `tel:`, WhatsApp links, written-out emails and Indian phone numbers; nothing guessed or decoded. OpenStreetMap listing contacts recorded too. Suppression list checked before storing. Fills an empty lead email/phone (dedupe respected). Runs automatically in daily discovery and on demand from the lead page. Tests with stubbed pages, plus one live check from the lead page (python.org: 2 pages, 3 emails with source). Inside a real discovery run UNVERIFIED |
| 6 | Prospect discovery (Places API) | IMPLEMENTED (4 Dec) | Official Places API (New) text search only; every field is Google's or null; no fallback data; "already a lead" by place ID; "Add as lead" stores place ID, name, type and city only (Maps terms). Live use BLOCKED until a key is set |
| 7 | Normalisation and dedupe | MISSING (in the platform) | Exists and is tested on the lead-engine branch; not ported yet |
| 8 | Lead qualification with reasons | PARTIAL | There is a scoring formula, but no stored explanation and no separation of facts from predictions |
| 9 | Website audit | PARTIAL | Real fetch with the SSRF guard; stored per lead and listed on the Audits page (tests + browser). Scores are heuristic indicators from HTML checks; PageSpeed Insights support exists only in the unused frontend engine (to be ported) |
| 10 | Lead management / pipeline | PARTIAL | Basic CRUD works. The stage vocabularies disagree between layers, and no transition rules are enforced |
| 11 | Outreach drafting | IMPLEMENTED (4 Dec) | Drafts from a real lead with placeholders filled deterministically; recipient taken from the lead and validated. The outreach-strategy agent is still a template |
| 12 | Approval before send | VERIFIED (4 Dec) | Outreach messages need owner/admin approval (conditional update, audit-logged); tests + browser. Agent-run approval fixed in S9 |
| 13 | Real sending | MISSING (by decision D-outreach) | No send path. The founder sends approved messages from their own email/WhatsApp and marks them sent; `/send` returns 501 |
| 14 | Suppression / opt-out | VERIFIED (4 Dec) | `suppressions` table; normalised email/phone; checked on draft, submit, approve and mark-sent; opt-out wording in a logged reply adds the sender automatically |
| 15 | Reply classification | PARTIAL | Replies are pasted in by hand. Opt-out wording is detected deterministically in outreach; the reply-classification agent now uses explicit keyword rules and says "Unclassified" when none match. No inbox ingest |
| 16 | Lead → client conversion | PARTIAL | Works, but it isn't idempotent or transactional |
| 17 | Client onboarding / requirements | MOCKED | The agent returns a static checklist |
| 18 | Projects / tasks | PARTIAL | Project CRUD has mass-assignment holes. The tasks table isn't used |
| 19 | Proposals | PARTIAL | A price map exists; no stored workflow |
| 20 | Billing / invoices | PARTIAL | Invoice CRUD works. The Stripe webhook can be forged and checkout is fake |
| 21 | Business analytics | VERIFIED (4 Dec) | Computed in SQL from leads, stage events, messages, replies, invoices and projects for 30d/90d/12m/all; null rates when there is nothing to divide; no MRR/ARR |
| 22 | AI organisation (agents) | PARTIAL (4 Dec) | 2 of 13 agents run (lead scoring and reply classification, fixed rules, no AI model); the other 11 are listed as planned and refuse to run (501) instead of returning canned output. Runs are stored with input/output. The multi-provider LLM gateway (frontend `lib/ai`) is still unused |
| 23 | Workflow automation (n8n) | PARTIAL | Workflow JSON and a validator exist. Webhook security has gaps; the trigger on the Next side is fake |
| 24 | Alerts (Telegram) | MISSING | Decided (D5), not built |
| 25 | CI quality gates | PARTIAL | Typecheck, tests, build and lint run. Playwright e2e (`tests/e2e/business-flow.e2e.ts`, 5 flows) passes locally against the dev servers (4 Dec) but is not wired into CI yet, and the audit step doesn't block |
| 26 | Notifications | VERIFIED (4 Dec) | Bell shows what needs attention, computed per organization from stored rows (messages to approve, today's discovered leads, overdue invoices, failed discovery runs); unit tests + e2e. Replaced an always-empty in-memory list |
| 27 | Website concept builder | IMPLEMENTED (4 Dec) | Prefills from a real lead; shows a rating only if stored on the lead; downloads a standalone HTML file; "Draft message" opens Outreach for that lead. Removed the fake demo link, invented rating/reviews/rankings/load time and the made-up ₹45,000 price. e2e covers lead prefill and download |
| 28 | Rate limiting | VERIFIED (4 Dec) | Per visitor behind the Next proxy (trusted `X-Forwarded-For`), per user when signed in; failed sign-ins only; tests in `tests/security/rate-limit-client-ip.test.ts`. Before this, every user shared one budget through the proxy |
