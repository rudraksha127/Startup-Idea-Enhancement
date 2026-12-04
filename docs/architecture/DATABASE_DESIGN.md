# Database Design & Schema Specification — Autonomous Agency OS

**Database Engine:** PostgreSQL 16 (via Supabase)  
**Security Model:** Row Level Security (RLS) on all tables  
**Status:** PROPOSED (Pending Gate 5 Approval)  

> **Implemented schema (3 Dec 2026, ADR-007):** the schema that is actually built is `supabase/migrations/20261203000001_platform_schema.sql`.
> - It has 18 tables that mirror the existing Express repository records. They are not the `PROSPECTS` model below.
> - RLS is enabled on every table with no policies, so only the API's service role can access data.
> - Composite foreign keys keep each lead's notes and audits inside the same tenant.
> - Status values are enforced with CHECK constraints.
> - `audit_logs` is append-only.
> - These guarantees are verified by `tests/db/platform-schema.test.ts`, which runs on PGlite.
>
> Later migrations (applied in filename order):
> - `20261203000002_webhook_events.sql`: processed webhook event ids, recorded in the same transaction as their effect (each event applies once).
> - `20261203000003_lead_pipeline.sql`: `leads.stage` (Prospect → … → Won / Lost, CHECK) replaces `qualification_status`; append-only `lead_stage_events`; dedupe keys.
> - `20261204000001_team_invites.sql` (4 Dec 2026): `users.status` (`active` | `invited`, default `active`), `users.invite_token_hash` (sha256 of the one-time token; the token itself is never stored) and `users.invite_expires_at`. A CHECK keeps them consistent (an invited user has a hash and an expiry; an active one has neither). A unique partial index covers the hash. Invited users cannot sign in.
> - `20261204000002_service_packages.sql` (4 Dec 2026): `templates` become each organization's own service packages. Adds `organization_id` (FK, NOT NULL; the old shared demo rows with no organization are deleted) and `updated_at` with the `set_updated_at` trigger, plus an index on `organization_id`.
>
> - `20261204000003_outreach_workflow.sql` (4 Dec 2026): new `suppressions` table (per organization; `kind` email|phone, normalised `value`, unique per org; RLS on). `outreach_messages`: statuses are now Draft, Pending_Approval, Approved, Rejected, Sent, Replied (old `Queued` rows go back to Pending_Approval); `campaign_id` is optional; adds `recipient`, `created_by`, `approved_by`, `approved_at`, `rejected_reason`, `updated_at` (trigger). CHECKs: an Approved/Sent/Replied message has `approved_by` and `approved_at`; a Sent/Replied one has `sent_at` (NOT VALID, so legacy rows are untouched). `replies.message_id` links a reply to its message.
> - `20261205000001_discovery.sql` (4 Dec 2026, Inc 4a): `organizations.discovery_daily_searches` (1–20, default 3). New `discovery_searches` (per org; `query`, `city`, `active`, `next_page_token`, `last_run_at`; unique per org on lower(query)+lower(city)). New `discovery_runs` (one row per search per IST day: UNIQUE `search_id, run_date`; `trigger`, `status`, counts `found, new_leads, duplicates, audited, no_website, errors`, `error`; query/city snapshot; `search_id` set null if the search is deleted). New `discovery_days` (primary key org + day; `summary_sent_at` claims the one Telegram summary a day). RLS on all three; anon/authenticated revoked.
> - `20261205000002_discovery_osm.sql` (4 Dec 2026, Inc 4a.1): `discovery_searches.source` (`osm` | `google`, default `osm`; existing searches become `osm`). `leads.osm_id` (OpenStreetMap element, e.g. `node/123`) with a partial unique index per organization (dedupe key, like `google_place_id`).
> - `20261206000001_lead_contacts.sql` (4 Dec 2026, Inc 4b): new `lead_contacts` (`kind` email|phone, normalised `value`, `display`, `whatsapp`, `role_address`, `source` business_website|openstreetmap, `source_url`, `found_at`; unique per lead + kind + value; cascades with the lead and organization; RLS, anon/authenticated revoked). `leads.contacts_checked_at`. `discovery_runs.with_contacts`.
> - `20261204000004_drop_campaigns.sql` (4 Dec 2026): drops the `campaigns` table and `outreach_messages.campaign_id` (founder decision: campaigns dropped; outreach is tracked per message). Adds index `outreach_messages_org_created_idx (organization_id, created_at desc)`.
>
> The design below is the longer-term target. Changes towards it go in new migrations.

---

## 1. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    PROSPECTS ||--o{ AUDITS : "undergoes"
    PROSPECTS ||--o| CLIENTS : "converts_to"
    CLIENTS ||--o{ PROJECTS : "commissions"
    CLIENTS ||--o{ AMC_SUBSCRIPTIONS : "maintains"
    PROSPECTS }o--|| SUPPRESSION_LIST : "checked_against"
    
    PROSPECTS {
        uuid id PK
        varchar business_name
        varchar website_url
        varchar locality
        varchar category
        varchar phone
        varchar email
        varchar source_provenance
        varchar pipeline_status
        int lead_fit_score
        timestamp created_at
        timestamp updated_at
    }

    AUDITS {
        uuid id PK
        uuid prospect_id FK
        float performance_score
        float lcp_seconds
        float cls_score
        boolean has_whatsapp_cta
        boolean has_contact_form
        boolean has_valid_ssl
        varchar audit_pdf_url
        jsonb raw_metrics
        timestamp audited_at
    }

    SUPPRESSION_LIST {
        uuid id PK
        varchar domain
        varchar phone
        varchar email
        varchar reason
        timestamp suppressed_at
    }

    CLIENTS {
        uuid id PK
        uuid prospect_id FK
        varchar company_name
        varchar primary_contact_name
        varchar primary_contact_phone
        varchar billing_address
        varchar gst_number
        timestamp onboarded_at
    }

    PROJECTS {
        uuid id PK
        uuid client_id FK
        varchar project_name
        varchar repository_url
        varchar staging_url
        varchar production_url
        varchar delivery_status
        numeric total_amount_inr
        numeric paid_amount_inr
        timestamp launched_at
    }

    AMC_SUBSCRIPTIONS {
        uuid id PK
        uuid client_id FK
        varchar tier_name
        numeric monthly_fee_inr
        varchar billing_frequency
        varchar status
        timestamp next_billing_date
        timestamp last_monitored_at
    }

    AUDIT_LOGS {
        uuid id PK
        varchar entity_type
        uuid entity_id
        varchar action
        jsonb old_data
        jsonb new_data
        uuid performed_by
        timestamp created_at
    }
```

---

## 2. SQL Schema Definitions & DDL

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. System Settings & Emergency Kill Switch
CREATE TABLE system_settings (
    key VARCHAR(64) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Seed Emergency Kill Switch (Enabled = Operating normally; Disabled = All stopped)
INSERT INTO system_settings (key, value) 
VALUES ('emergency_kill_switch', '{"is_active": false, "reason": "Normal operations"}');

-- 2. Suppression List
CREATE TABLE suppression_list (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    domain VARCHAR(255) UNIQUE,
    phone VARCHAR(32) UNIQUE,
    email VARCHAR(255) UNIQUE,
    reason VARCHAR(255) NOT NULL,
    suppressed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_suppression_domain ON suppression_list(domain);
CREATE INDEX idx_suppression_phone ON suppression_list(phone);

-- 3. Prospects Registry
CREATE TYPE pipeline_status_type AS ENUM (
    'DISCOVERED', 'AUDITED', 'QUALIFIED', 'OUTREACH_STAGED', 
    'IN_DISCUSSION', 'PROPOSAL_SENT', 'WON', 'LOST', 'SUPPRESSED'
);

CREATE TABLE prospects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_name VARCHAR(255) NOT NULL,
    website_url VARCHAR(512) NOT NULL,
    locality VARCHAR(128) NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'SKILL_TRAINING',
    phone VARCHAR(32),
    email VARCHAR(255),
    source_provenance VARCHAR(255) NOT NULL,
    pipeline_status pipeline_status_type DEFAULT 'DISCOVERED',
    lead_fit_score INTEGER CHECK (lead_fit_score >= 0 AND lead_fit_score <= 100),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_prospects_status ON prospects(pipeline_status);
CREATE INDEX idx_prospects_locality ON prospects(locality);

-- 4. Technical Audits
CREATE TABLE audits (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    prospect_id UUID NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
    performance_score NUMERIC(5,2),
    lcp_seconds NUMERIC(5,2),
    cls_score NUMERIC(5,3),
    has_whatsapp_cta BOOLEAN DEFAULT FALSE,
    has_contact_form BOOLEAN DEFAULT FALSE,
    has_valid_ssl BOOLEAN DEFAULT TRUE,
    audit_pdf_url VARCHAR(512),
    raw_metrics JSONB,
    audited_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audits_prospect ON audits(prospect_id);

-- 5. Clients
CREATE TABLE clients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    prospect_id UUID REFERENCES prospects(id) ON DELETE SET NULL,
    company_name VARCHAR(255) NOT NULL,
    primary_contact_name VARCHAR(128) NOT NULL,
    primary_contact_phone VARCHAR(32) NOT NULL,
    billing_address TEXT,
    gst_number VARCHAR(32),
    onboarded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 6. Projects
CREATE TYPE project_status_type AS ENUM (
    'INITIALIZED', 'IN_DEVELOPMENT', 'STAGING_REVIEW', 'PAYMENT_PENDING', 'DEPLOYED', 'MAINTENANCE'
);

CREATE TABLE projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    project_name VARCHAR(255) NOT NULL,
    repository_url VARCHAR(512),
    staging_url VARCHAR(512),
    production_url VARCHAR(512),
    delivery_status project_status_type DEFAULT 'INITIALIZED',
    total_amount_inr NUMERIC(10,2) NOT NULL,
    paid_amount_inr NUMERIC(10,2) DEFAULT 0.00,
    launched_at TIMESTAMP WITH TIME ZONE
);

-- 7. AMC Subscriptions
CREATE TYPE amc_status_type AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED', 'OVERDUE');

CREATE TABLE amc_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    tier_name VARCHAR(64) DEFAULT 'Growth & Uptime Retainer',
    monthly_fee_inr NUMERIC(10,2) NOT NULL DEFAULT 3500.00,
    billing_frequency VARCHAR(32) DEFAULT 'QUARTERLY_ADVANCE',
    status amc_status_type DEFAULT 'ACTIVE',
    next_billing_date DATE NOT NULL,
    last_monitored_at TIMESTAMP WITH TIME ZONE
);

-- 8. Immutable Audit Trail
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    entity_type VARCHAR(64) NOT NULL,
    entity_id UUID NOT NULL,
    action VARCHAR(64) NOT NULL,
    old_data JSONB,
    new_data JSONB,
    performed_by UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
```

---

## 3. Row Level Security (RLS) Policies

```sql
-- Enable RLS on all tables
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppression_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE amc_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Allow authenticated operator full access to all agency records
CREATE POLICY "Operator full access" ON system_settings 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON suppression_list 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON prospects 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON audits 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON clients 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON projects 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON amc_subscriptions 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Operator full access" ON audit_logs 
    FOR ALL TO authenticated USING (true) WITH CHECK (true);
```


---

## 7. MongoDB & Mongoose Schema Specification (Full-Stack SaaS Migration)

Per the SaaS Migration specification, the operational application implements MongoDB via Mongoose with multi-tenancy (`organizationId`), indexing, and typed schemas:

### 7.1 Mongoose Collections & Models

1. **`organizations` (`src/models/Organization.ts`)**
   - Fields: `name` (String), `slug` (String, unique index), `plan` ('free' | 'starter' | 'pro' | 'enterprise'), `credits` (Number), `settings` (Object), `createdAt`, `updatedAt`.
2. **`users` (`src/models/User.ts`)**
   - Fields: `name` (String), `email` (String, unique index), `passwordHash` (String), `role` ('admin' | 'operator' | 'viewer'), `organizationId` (ObjectId ref Organization), `avatarInitials` (String).
3. **`leads` (`src/models/Lead.ts`)**
   - Multi-tenant model indexed by `organizationId`, `status`, `category`, `createdAt`, and compound text index on `businessName`, `category`, `address`.
   - Rich intelligence fields:
     - `performanceScores`: `website`, `seo`, `performance`, `mobile`, `accessibility`, `security` (0-100 integers).
     - `painPoints`: `string[]` (concrete issues identified during analysis).
     - `competitors`: `Array<{ name: string; rating: number; price: string; note: string }>`
     - `actionPlan`: `Array<{ phase: string; title: string; description: string; timeEstimate: string }>`
     - `websiteAudit`: Core Web Vitals (`lcp`, `cls`, `fid`, `inp`, `fcp`, `ttfb`, `sslValid`, `mobileFriendly`, `hasForms`, `hasWhatsappCta`).
     - `aiInsights`: `summary`, `angle`, `recommendedOffer`, `elevatorPitch`, `riskFactors`.
4. **`leadnotes` (`src/models/LeadNote.ts`)**
   - Audit trail and operator notes linked to `leadId` and `organizationId`.
   - Fields: `leadId`, `organizationId`, `author`, `authorRole`, `content`, `type` ('note' | 'call' | 'email' | 'meeting' | 'audit').
5. **`projects` (`src/models/Project.ts`)**
   - Delivery projects with `title`, `clientName`, `leadId`, `organizationId`, `status` ('Briefing' | 'In Progress' | 'Review' | 'Delivered' | 'On Hold'), `budget`, `deadline`, `tasks` checklist with completed status.
6. **`outreachmessages` (`src/models/OutreachMessage.ts`)**
   - Outbound campaign tracking with `leadId`, `organizationId`, `toEmail`, `channel` ('Email' | 'WhatsApp'), `subject`, `body`, `status` ('Draft' | 'Scheduled' | 'Sent' | 'Delivered' | 'Replied' | 'Bounced'), `sentAt`.
7. **`agentconfigs` (`src/models/AgentConfig.ts`)**
   - Autonomous agent fleet configuration (`name`, `role`, `status` 'Running' | 'Idle' | 'Paused', `dailyTarget`, `processedToday`, `accuracyRate`, `lastRunAt`).
