# AgencyOS — End-to-End Workflows

Each step is marked **[ok]** if it is verified as working, **[gap]** if it exists but is broken or partial, or **[missing]** if it does not exist.

## W1. Discover → Lead → Audit → Qualify → Pipeline → Convert (revenue-critical)

```
Map Explorer (map-explorer/page.tsx)
  → POST /api/maps/places (Next) → Places API (New) searchText   [ok: official API | gap: invents rating/reviews; sample list when no key]
  → handleAddLead → POST /api/leads (Next) → Express /leads, falling back to Mongo   [gap: googlePlaceId not sent; no dedupe; in-memory store]
  → POST /api/leads/:id/audit (Next, Mongo + frontend audit-engine copy)   [gap: Express audit engine not used from the UI; SSRF gaps]
  → qualification (agent formula, never persisted with reasons)   [gap]
  → PATCH status (UI vocabulary ≠ storage vocabulary)   [gap]
  → POST /api/leads/:id/convert (Next, Mongo)   [gap: not idempotent, not transactional]
  → Client + Project   [gap: Express invents a placeholder client id]
```

**Target:** Increment 4. Acceptance criteria are in [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md).

## W2. Outreach → Approval → Send → Reply

```
Campaign create (Express /campaigns)   [ok: CRUD]
  → message draft (Draft, or Queued when dryRunMode=false)   [gap: nothing consumes Queued]
  → approval   [missing for messages; agent approval is a stub]
  → suppression check   [missing]
  → send   [missing: correctly, nothing can send]
  → reply ingest and classification   [gap: keyword classifier only, no inbox ingest]
```

**Target:** Increment 5.

## W3. Client → Onboarding → Project → Delivery → Maintenance

- Client and Project CRUD exist **[gap: mass assignment]**.
- The onboarding, planning, QA and maintenance agents return canned output **[gap]**.

**Target:** Increment 6.

## W4. Agent run with human approval

```
POST /agents/:id/run → validate → reserve credit → pause (requiresApproval) → POST /agents/runs/:runId/approve
```

Credits are reserved before validation, and `approve` is a stub that never executes the run **[gap]**.

**Target:** Increment 1.7 and Increment 2.
