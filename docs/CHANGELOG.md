# Changelog — Autonomous Agency OS

All notable changes to the Autonomous Agency OS architecture, documentation, and implementation will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased] — branch `claude/platform-baseline`
### Added
- Supabase Postgres schema (18 tables, RLS lock-down, tenant-consistent foreign keys, status checks, append-only audit log), tested on PGlite (ADR-007).
- `docs/agencyos/`: a verified system baseline, feature matrix, security assessment, debt register, roadmap and recoverable engineering state.
### Changed
- `docs/execution/CURRENT_STATUS.md` and `docs/planning/BACKLOG.md` are marked superseded.

## [0.2.0] — 2026-10-18
### Added
- Comprehensive Multidisciplinary Industry Expert Council Review (Executive, Engineering, Security, Legal, Financial, Red Team pre-mortem).
- Complete Product Documentation System in `docs/` (`PRD.md`, `SYSTEM_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `API_SPECIFICATION.md`, `TEST_STRATEGY.md`, `SECURITY_AND_PRIVACY.md`, `ROADMAP.md`, `BACKLOG.md`).
- Formal Architecture Decision Records (ADR-001, ADR-002, ADR-003).
- Full Production Readiness Evaluation Framework across Gates A through H.
- Traceable Engineering Backlog with 24 prioritized tasks (`TASK-001` through `TASK-024`).

### Changed
- Shifted initial target ICP from generic coaching institutes to **Vocational & Skill-Training Institutes** in Vijay Nagar, Indore based on empirical market findings.
- Re-architected external automation from unprompted cold outreach sequences to an **Internal Conversion Audit & Intelligence Engine** to satisfy DPDP Act 2023 and Meta WhatsApp anti-spam policies.

---

## [0.1.0] — 2026-10-18
### Added
- Initial project canonical master brief (`PROJECT_MASTER_BRIEF.md`).
- Primary market and regulatory research dossier (`research/`).
- Initial project README.
