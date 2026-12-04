# API Specification & Contracts — Autonomous Agency OS

**Version:** 1.0.0-draft  
**Protocol:** REST (HTTPS / JSON) + Asynchronous Webhooks  
**Status:** PROPOSED (Pending Gate 5 Approval)  

---

## 1. Authentication & Security Headers

All administrative API endpoints require an authenticated Supabase session JWT passed via standard Bearer token or signed session cookie:
```http
Authorization: Bearer <SUPABASE_JWT_TOKEN>
Content-Type: application/json
```
Webhooks dispatched to or from n8n use a pre-shared cryptographic HMAC secret passed in the `X-Agency-Signature` header.

---

## 2. API Endpoints

### 2.1 Prospect Management

#### `POST /api/prospects`
Create a new prospect record with deterministic suppression validation.

**Request Payload:**
```json
{
  "businessName": "Indore Coding Academy",
  "websiteUrl": "https://indorecoding.example.com",
  "locality": "Vijay Nagar",
  "category": "SKILL_TRAINING",
  "phone": "+919826012345",
  "email": "contact@indorecoding.example.com",
  "sourceProvenance": "DIRECT_COMMERCIAL_DIRECTORY"
}
```

**Responses:**
- `201 Created`:
  ```json
  {
    "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    "status": "DISCOVERED",
    "createdAt": "2026-10-18T10:00:00Z"
  }
  ```
- `409 Conflict`: Target domain or phone is in `suppression_list` (cannot be added).
- `400 Bad Request`: Validation failure (invalid URL or unapproved source).

---

### 2.2 Programmatic Audit Execution

#### `POST /api/audits/trigger`
Dispatch a headless audit job for an approved prospect.

**Request Payload:**
```json
{
  "prospectId": "7c9e6679-7425-40de-944b-e07fc1f90ae7"
}
```

**Responses:**
- `202 Accepted`: Audit job queued for background execution via n8n webhook.
  ```json
  {
    "jobId": "job_998124_audit",
    "status": "QUEUED",
    "estimatedDurationSeconds": 45
  }
  ```
- `403 Forbidden`: Emergency kill switch is currently active.

---

### 2.3 n8n Webhook Ingest (Audit Result Callback)

#### `POST /api/webhooks/audit-completed`
Webhook receiver called by n8n when PageSpeed and DOM analysis finish.

**Request Payload:**
```json
{
  "prospectId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "performanceScore": 38.0,
  "lcpSeconds": 5.4,
  "clsScore": 0.18,
  "hasWhatsappCta": false,
  "hasContactForm": true,
  "hasValidSsl": true,
  "auditPdfUrl": "https://storage.supabase.co/audits/indore-coding-audit.pdf",
  "leadFitScore": 82
}
```

**Responses:**
- `200 OK`: Database updated, prospect moved to `QUALIFIED`, real-time event broadcast to dashboard.
- `401 Unauthorized`: Invalid `X-Agency-Signature`.

---

### 2.4 Emergency System Control

#### `POST /api/system/kill-switch`
Instantly halt or resume all automated workflows.

**Request Payload:**
```json
{
  "isActive": true,
  "reason": "Investigating suspicious external API rate limit spikes"
}
```

**Response:**
- `200 OK`:
  ```json
  {
    "emergencyKillSwitch": true,
    "timestamp": "2026-10-18T12:30:00Z",
    "activeWorkflowsTerminated": true
  }
  ```


---

## 3. Next.js App Router Application API Contracts (Implemented)

The following 15 Route Handlers are implemented and verified in `src/app/api/`:

### 3.1 Authentication
- `POST /api/auth/login`: Accepts `{ email, password }`, verifies bcrypt hash, sets HTTP-only `agencyos_session` JWT cookie.
- `POST /api/auth/register`: Accepts `{ name, email, password, orgName }`, creates organization & user, sets cookie.
- `GET /api/auth/me`: Reads session cookie, returns sanitized current user & organization context.
- `POST /api/auth/logout`: Clears session cookie.

### 3.2 Dashboard & Metrics
- `GET /api/dashboard/metrics`: Returns aggregated KPIs (`totalLeads`, `contactedLeads`, `convertedClients`, `pipelineRevenue`, `leadsGrowth` 6-month array, `leadsBySource` array, `agentSummary`).
- `GET /api/dashboard/activity`: Returns recent activity events with icons, timestamps, and status badges.

### 3.3 Leads Pipeline
- `GET /api/leads`: Paginated, filtered, and sorted lead query. Query parameters: `page`, `limit`, `status`, `category`, `search`, `sortBy`, `sortOrder`. Returns `{ leads, pagination, counts }`.
- `POST /api/leads`: Validates body against `createLeadSchema` (Zod), stores new lead with default scores.
- `GET /api/leads/[leadId]`: Retrieves complete intelligence dossier by MongoDB ObjectId or lead slug.
- `PATCH /api/leads/[leadId]`: Partial update with `updateLeadSchema` validation (e.g. status transition, notes, scores).
- `DELETE /api/leads/[leadId]`: Soft-archives or removes lead.
- `GET /api/leads/export`: Streams or downloads CSV file using PapaParse. Supports optional `?ids=` or filter params.
- `POST /api/leads/import`: Ingests CSV file payload, parses rows, validates required fields, inserts leads.
- `GET /api/leads/[leadId]/notes`: Lists chronological activity notes for a lead.
- `POST /api/leads/[leadId]/notes`: Creates a new activity note (`note`, `call`, `email`, `meeting`, `audit`).
- `POST /api/leads/[leadId]/outreach`: always 501 `SENDING_NOT_AVAILABLE`. AgencyOS does not send (see 3.6).

### 3.4 Projects & Autonomous Fleet
- `GET /api/projects`: Lists delivery projects with task checklists and budget trackers.
- `POST /api/projects`: Generates dev-ready project brief and pipeline card.
- Agents (Express `/api/v1/agents`, proxied by Next `/api/agents`, `/api/agents/:id/run`, `/api/agents/runs`, `/api/agents/runs/:runId/approve`) — 4 Dec 2026:
  - `GET /agents` → `{ agents[] }`, each `agentId, name, category, role, description, available, status ("Available"|"Not built yet"), engine, requiresApproval, autonomyLevel, version`. Only `lead-qualification` and `reply-classification` are available (fixed rules, no AI model).
  - `POST /agents/:id/run` (body = agent input; one credit) → `{ runId, status, outputPayload, ... }`. A placeholder agent → 501 `AGENT_NOT_IMPLEMENTED`, before any credit is taken.
  - `GET /agents/runs` (and `/agents/:id/runs`) → `{ runs[] }` with `runId, agentId, agentName, status (PAUSED shown as AWAITING_APPROVAL), input, output, durationMs, createdAt`.
  - `POST /agents/runs/:runId/approve` (owner/admin): executes a paused run exactly once (409 if already decided).
  - `PATCH /agents/:id` → 501 `NOT_IMPLEMENTED` (no per-organization agent settings yet).

### 3.8 Discovery, audits and search — 4 Dec 2026
- `GET /maps/status` → `{ configured, status, provider: "Google Places API (New)", env, message, attribution }`.
- `POST /maps/places/search` `{ query, city, pageToken? }` → `{ places[], nextPageToken|null, source }`; each place: `placeId, name, primaryType, typeLabel, address, location, rating|null, reviewCount|null, phone|null, website|null, googleMapsUrl, businessStatus, alreadyLead, leadId`. No key → 503 `PLACES_NOT_CONFIGURED`; Google errors → 502 `PLACES_UNREACHABLE`/`PLACES_ERROR`. No sample data, no caching; only place IDs are matched against stored leads. Next: `POST /api/maps/places`, `GET /api/maps/status`.
- `GET /leads/audits` → `{ audits[] }`: the organization's stored audits, newest first (`auditId, leadId, businessName, website, performanceScore, seoScore, accessibilityScore, mobileScore, detectedTech[], issues[], createdAt`). Next: `GET /api/audits`. Audits run per lead: `POST /leads/:leadId/audit` (an unreachable site stores nothing and returns `audit: null, dataMode: "unreachable"`).
- `GET /search?q=` → `{ results[] }` (`id, type lead|client|project, title, subtitle, href`) over the organization's own leads, clients and projects; `%`/`_` matched literally; fewer than 2 characters → empty. Next: `GET /api/search`.

### 3.9 Daily discovery (Express `/api/v1/discovery`, proxied by Next `/api/discovery/*`) — 4 Dec 2026
- `GET /discovery/searches` → `{ searches[], dailySearches, placesConfigured }`; each search `searchId, query, city, source (osm|google), active, nextPageToken?, lastRunAt?`.
- `POST /discovery/searches` `{ query, city, source? = "osm" }` (owner/admin) → 201 `{ search }`; 400 invalid; 409 `DUPLICATE_SEARCH` (same query and city, case-insensitive).
- `PATCH /discovery/searches/:id` `{ active?, query?, city?, source? }` and `DELETE /discovery/searches/:id` (owner/admin); another organization's id → 404.
- `PUT /discovery/settings` `{ dailySearches: 1–20 }` (owner/admin).
- `GET /discovery/runs` → `{ runs[] }` (newest first): `runId, query, city, runDate (IST), trigger schedule|manual, status running|completed|failed|skipped, found, newLeads, duplicates, audited, noWebsite, errors, error?`.
- `POST /discovery/run` (owner/admin, rate-limited) → `{ runDate, dailySearches, runs[], leads[] }`: runs today's due searches in the same daily slots as the scheduler (a search already run today is not run again; a skipped slot can be retried).
- `POST /n8n/webhook/discovery-tick` (n8n HMAC or `x-n8n-secret`; 503 without `N8N_WEBHOOK_SECRET`) → `{ orgs, summaries }`: the scheduler tick, for hosts that sleep the API.
- `GET /leads?new=today` → only leads added by daily discovery (either source) since the start of today (IST), best score first.
- OpenStreetMap searches (Inc 4a.1) call the public Overpass API (`OVERPASS_URL`, comma-separated, default overpass-api.de then overpass.kumi.systems). No credit is used. A busy server (429/5xx, timeout, error page) is followed by the next; when all are busy the run is `skipped` and retried by a later tick. Unknown city or a rejected query → `failed`. Leads get `source = "OpenStreetMap (daily)"`, `osmId`, and ODbL attribution in `sourceAttribution`.
- `POST /leads` also accepts `osmId` (`node|way|relation/<id>`); a second lead with the same `osmId` in an organization → 409 `DUPLICATE_LEAD`.

### 3.10 Lead contacts (Express `/api/v1/leads/:leadId/contacts`, proxied by Next `/api/leads/[leadId]/contacts*`) — 4 Dec 2026
- `GET /leads/:leadId/contacts` → `{ contacts[], checkedAt }`; each contact `contactId, kind email|phone, value (normalised), display, whatsapp, roleAddress, source business_website|openstreetmap, sourceUrl, foundAt`. Another organization's lead → 404.
- `POST /leads/:leadId/contacts/find` (rate-limited) → `{ contacts[], checkedAt, added, skippedOptedOut, pagesChecked[], reachable, filled { email?, phone? } }`. Reads the lead's website home page and at most one same-site contact page (SSRF-guarded, ≤3 redirects, private targets refused). Contacts on the suppression list are not stored. Empty lead email/phone are filled unless the value belongs to another lead. 400 `NO_WEBSITE` when the lead has no website.
- Daily discovery runs the same check for each new lead whose website answered; `discovery_runs.withContacts` counts new leads with at least one stored contact, and the daily summary reports it. For Google-found leads the website is used in memory only, so `sourceUrl` holds only the page path.

### 3.11 Notifications (Express `/api/v1/notifications`, proxied by Next `/api/notifications`) — 4 Dec 2026
- `GET /notifications` (signed in) → `{ notifications[{ id, title, detail, time, category, unread, href }], unreadCount }`. Computed on each call from the organization's own rows: messages in `Pending_Approval`, leads added by daily discovery today (IST), invoices `Overdue` or `Pending` past `due_date`, discovery runs `failed` today. Nothing is stored; an item disappears when the work is done. The old in-memory `POST` (mark read) is removed.

### Rate limits and client addresses — 4 Dec 2026
- Express sets `trust proxy` from `TRUST_PROXY` (default `loopback, linklocal, uniquelocal`); the Next proxy and the auth forwarder pass the browser's `X-Forwarded-For`, so limits apply per visitor, not to the Next server as a whole.
- General: 300 requests/minute per signed-in user (per IP when anonymous). Sign-in and invite links: 10 **failed** attempts per 15 minutes per IP. Registration: 20 per hour per IP. Agent runs and contact finding: 20/minute per IP.

### 3.6 Outreach (Express `/api/v1/outreach`, proxied by Next `/api/outreach/*`) — 4 Dec 2026
AgencyOS never sends. Every forward step re-checks the opt-out list (409 `SUPPRESSED`).
- `GET /outreach/messages?status=&leadId=` → `{ messages[], counts{status: n} }`. Each message: `id, leadId, businessName, channel (Email|WhatsApp), recipient, subject, body, status, approvedBy, approvedAt, rejectedReason, sentAt, createdAt, updatedAt, suppressed`.
- `POST /outreach/messages` `{ leadId, channel, subject?, body, recipient? }` → 201 Draft. The lead must exist in the org (404); the recipient defaults to the lead's email/phone (422 `NO_RECIPIENT`); placeholders `{{business_name}} {{contact_name}} {{city}} {{website}} {{category}}` are filled.
- `PATCH /outreach/messages/:id` `{ subject?, body?, recipient? }`: only Draft/Rejected (422 `NOT_EDITABLE`); a Rejected message returns to Draft.
- `DELETE /outreach/messages/:id`: not for Sent/Replied (422).
- `POST /outreach/messages/:id/submit` (Draft → Pending_Approval), `/approve` (owner/admin; → Approved, records who/when), `/reject` `{ reason }` (owner/admin), `/draft` (back to Draft), `/mark-sent` (Approved → Sent), `/reply` `{ body, intent, optOut }` (Sent → Replied; opt-out wording adds the sender to the list; returns `{ message, optOutDetected, suppressed }`). Illegal moves → 422 `INVALID_TRANSITION` with `allowed`. Concurrent duplicates → 409.
- `POST /outreach/messages/:id/send` → 501 `SENDING_NOT_AVAILABLE`.
- `GET /outreach/replies`.
- `GET /outreach/suppressions`; `POST /outreach/suppressions` `{ value, reason? }` (email or phone, normalised; 201 added / 200 already listed); `DELETE /outreach/suppressions/:id` (owner/admin, audit-logged).
- `/campaigns` was removed on 4 Dec 2026 (campaigns dropped); requests get 404.

### 3.7 Analytics (Express `/api/v1/analytics/overview?range=30d|90d|12m|all`)
Returns `kpis{totalLeads, leadsAdded, won, lost, winRate|null, messagesSent, replyRate|null, activeProjects}`, `funnel[]`, `leadsByStage`, `movements`, `sources[]` (with win rate), `categories[]`, `cities[]`, `outreach{drafted, awaitingApproval, approved, sent, replied, positiveReplies, replyRate, optOuts}`, `channelPerformance[]`, `revenue{paid[], outstanding[], chartCurrency, monthly[12], topClients[]}` (per currency), `projects{active, onHold, completed, cancelled, activeBudget}`. All from stored rows; no MRR/ARR.

### 3.5 System Health
- `GET /api/health`: proxied to Express `/api/v1/health`, which reports the real result of `select 1`.
