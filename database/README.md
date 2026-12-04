# database/

The application database is **Supabase Postgres**. Its schema lives in `supabase/migrations/` and is described in
`docs/architecture/DATABASE_DESIGN.md`; Express reaches it through the repositories in `backend/src/repositories/`.

What remains here:

- `schemas/` — zod contracts for a few entities, used by `tests/contract/api-contracts.test.ts`.

The earlier MongoDB models, seed data, index/migration scripts, backup scripts and Zoho Catalyst notes were removed
in Increment 3 (they described a data layer the product no longer uses). Git history keeps them.
