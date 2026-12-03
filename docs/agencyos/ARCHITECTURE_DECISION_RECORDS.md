# AgencyOS — Architecture Decision Records (index)

The ADRs themselves live in [`docs/architecture/decisions/`](../architecture/decisions/). This file only lists them.

| ADR | Title | Status |
|---|---|---|
| ADR-001 | Core tech stack | Historical |
| ADR-002 | Audit engine inward pivot | Historical |
| ADR-003 | Client headless CMS | Historical |
| ADR-004 | Next.js + MongoDB SaaS migration | **Superseded by ADR-007** (persistence) |
| ADR-005 | Cloudflare Pages + Zoho/Express topology | **Partly superseded by ADR-007.** Express stays; the Catalyst datastore is replaced. Where Express is hosted is still open |
| ADR-006 | Lean lead-engine rebuild (branch `claude/agency-os-evaluation-7ea4c8` only) | **Reversed.** The founder chose to build inside the existing platform |
| [ADR-007](../architecture/decisions/ADR-007-supabase-behind-existing-repositories.md) | Supabase Postgres behind the existing repositories; Express is the single API | **Accepted**, 3 Dec 2026 |
