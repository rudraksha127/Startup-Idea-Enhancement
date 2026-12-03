-- AgencyOS platform schema (ADR-007): Supabase Postgres behind the existing Express repositories.
--
-- Access model:
--   * Only the Express API talks to the database, using the service_role key (server-side only).
--   * RLS is ENABLED on every table with NO policies, so the anon and authenticated keys can read or write nothing.
--   * Tenant isolation is enforced in two places:
--       1. every repository query filters on organization_id;
--       2. composite foreign keys stop a child row from pointing at another tenant's lead.
--   * Status CHECK constraints mirror the TypeScript record types in catalyst.types.ts.
--     A write outside them now fails loudly instead of being stored.
--   * IDs stay text so the existing ids ("lead_...", "org_...") keep working unchanged.

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- tenants & users
create table public.organizations (
  org_id      text primary key,
  name        text not null,
  slug        text not null unique,
  plan        text not null default 'free',
  credits     integer not null default 0 check (credits >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.users (
  user_id          text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  name             text not null,
  email            text not null,
  password_hash    text not null,
  role             text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index users_email_unique on public.users (lower(email));
create index users_org_idx on public.users (organization_id);

-- ---------------------------------------------------------------- leads
create table public.leads (
  lead_id               text primary key,
  organization_id       text not null references public.organizations(org_id) on delete cascade,
  business_name         text not null,
  category              text not null default '',
  address               text,
  city                  text,
  phone                 text,
  website               text,
  rating                numeric check (rating is null or (rating >= 0 and rating <= 5)),
  review_count          integer check (review_count is null or review_count >= 0),
  opportunity_score     numeric check (opportunity_score is null or (opportunity_score >= 0 and opportunity_score <= 100)),
  qualification_status  text not null default 'New'
    check (qualification_status in ('New','Contacted','Qualified','Proposal','Converted','Disqualified')),
  source                text not null,
  source_attribution    text,
  google_place_id       text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (lead_id, organization_id)
);
create index leads_org_created_idx on public.leads (organization_id, created_at desc);
create unique index leads_org_place_unique on public.leads (organization_id, google_place_id)
  where google_place_id is not null;

create table public.lead_audits (
  audit_id             text primary key,
  lead_id              text not null,
  organization_id      text not null,
  performance_score    numeric not null check (performance_score between 0 and 100),
  seo_score            numeric not null check (seo_score between 0 and 100),
  accessibility_score  numeric not null check (accessibility_score between 0 and 100),
  mobile_score         numeric not null check (mobile_score between 0 and 100),
  detected_tech        text,
  issues_json          text,
  created_at           timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(lead_id, organization_id) on delete cascade
);
create index lead_audits_lead_idx on public.lead_audits (organization_id, lead_id, created_at desc);

create table public.lead_notes (
  note_id          text primary key,
  lead_id          text not null,
  organization_id  text not null,
  author           text not null,
  text             text not null,
  created_at       timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(lead_id, organization_id) on delete cascade
);
create index lead_notes_lead_idx on public.lead_notes (organization_id, lead_id, created_at desc);

-- ---------------------------------------------------------------- outreach
create table public.campaigns (
  campaign_id       text primary key,
  organization_id   text not null references public.organizations(org_id) on delete cascade,
  name              text not null,
  service           text not null default '',
  channel           text not null check (channel in ('Email','WhatsApp','Multi-channel')),
  audience          text not null default '',
  status            text not null default 'Draft'
    check (status in ('Draft','Pending_Approval','Active','Paused','Completed')),
  sent_count        integer not null default 0 check (sent_count >= 0),
  open_rate         numeric not null default 0,
  reply_rate        numeric not null default 0,
  meeting_count     integer not null default 0 check (meeting_count >= 0),
  leads_targeted    integer,
  opened_count      integer,
  replied_count     integer,
  converted_count   integer,
  template_subject  text,
  -- AGENTS.md rule 5: outbound connectors default to dry-run.
  dry_run_mode      boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index campaigns_org_idx on public.campaigns (organization_id, created_at desc);

-- lead_id / campaign_id on the following tables are NOT foreign keys yet: current code paths
-- (n8n ingest, campaign drafts) can reference ids that were never persisted. Tighten when the
-- repositories are ported and those paths are verified.
create table public.outreach_messages (
  message_id       text primary key,
  campaign_id      text not null,
  lead_id          text not null,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  channel          text not null,
  subject          text not null default '',
  body             text not null,
  status           text not null default 'Draft'
    check (status in ('Draft','Pending_Approval','Queued','Sent','Failed','Replied')),
  sent_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index outreach_messages_org_idx on public.outreach_messages (organization_id, campaign_id);

create table public.replies (
  reply_id         text primary key,
  lead_id          text not null,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  sender           text not null,
  body             text not null,
  intent           text not null
    check (intent in ('POSITIVE_LEAD','INFORMATION_REQUEST','OBJECTION','NOT_INTERESTED','OUT_OF_OFFICE')),
  sentiment        text not null check (sentiment in ('Positive','Neutral','Negative')),
  status           text not null default 'Unread' check (status in ('Unread','Reviewed','Actioned')),
  received_at      timestamptz not null default now()
);
create index replies_org_idx on public.replies (organization_id, received_at desc);

create table public.meetings (
  meeting_id        text primary key,
  lead_id           text not null,
  organization_id   text not null references public.organizations(org_id) on delete cascade,
  title             text not null,
  scheduled_at      timestamptz not null,
  duration_minutes  integer not null check (duration_minutes > 0),
  meet_link         text,
  status            text not null default 'Scheduled' check (status in ('Scheduled','Completed','Cancelled')),
  attendees_json    text,
  created_at        timestamptz not null default now()
);
create index meetings_org_idx on public.meetings (organization_id, scheduled_at);

create table public.proposals (
  proposal_id        text primary key,
  lead_id            text not null,
  organization_id    text not null references public.organizations(org_id) on delete cascade,
  title              text not null,
  total_amount       numeric(14,2) not null check (total_amount >= 0),
  currency           text not null,
  milestones_json    text,
  deliverables_json  text,
  status             text not null default 'Draft'
    check (status in ('Draft','Pending_Review','Approved','Signed','Rejected')),
  created_at         timestamptz not null default now()
);
create index proposals_org_idx on public.proposals (organization_id, created_at desc);

-- ---------------------------------------------------------------- delivery & billing
create table public.clients (
  client_id        text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  name             text not null,
  domain           text,
  type             text,
  location         text,
  phone            text,
  email            text,
  contact_person   text,
  status           text not null default 'Active' check (status in ('Active','Onboarding','Completed','Archived')),
  total_value      numeric(14,2) not null default 0,
  projects_count   integer not null default 0 check (projects_count >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index clients_org_idx on public.clients (organization_id, created_at desc);

-- client_id is NOT a foreign key yet: projects.service and billing.service currently invent
-- placeholder client ids (`cli_${Date.now()}`, `cli_init_${orgId}`). Fix those first.
create table public.projects (
  project_id       text primary key,
  client_id        text not null,
  client_name      text,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  name             text not null,
  subtitle         text,
  type             text not null default '',
  status           text not null default 'Active' check (status in ('Active','Completed','On Hold','Cancelled')),
  budget           numeric(14,2) not null default 0,
  amount_paid      numeric(14,2) not null default 0,
  amount_due       numeric(14,2) not null default 0,
  progress         numeric not null default 0 check (progress between 0 and 100),
  deadline         timestamptz,
  milestones_json  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index projects_org_idx on public.projects (organization_id, created_at desc);

create table public.tasks (
  task_id          text primary key,
  project_id       text not null,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  title            text not null,
  status           text not null default 'Todo' check (status in ('Todo','In Progress','Review','Done')),
  priority         text not null default 'Medium' check (priority in ('Low','Medium','High','Urgent')),
  assignee         text,
  due_date         timestamptz,
  created_at       timestamptz not null default now()
);
create index tasks_org_project_idx on public.tasks (organization_id, project_id);

create table public.invoices (
  invoice_id         text primary key,
  organization_id    text not null references public.organizations(org_id) on delete cascade,
  client_id          text not null,
  client_name        text,
  project_title      text,
  invoice_number     text,
  payment_method     text,
  stripe_invoice_id  text unique,
  amount             numeric(14,2) not null check (amount >= 0),
  currency           text not null,
  status             text not null default 'Draft' check (status in ('Draft','Pending','Paid','Overdue','Cancelled')),
  due_date           timestamptz,
  paid_at            timestamptz,
  created_at         timestamptz not null default now()
);
create index invoices_org_idx on public.invoices (organization_id, created_at desc);

-- ---------------------------------------------------------------- global catalogue (no tenant)
create table public.templates (
  template_id      text primary key,
  name             text not null,
  category         text not null,
  category_badge   text,
  preview_image    text,
  description      text,
  base_price       numeric(14,2) not null default 0 check (base_price >= 0),
  rating           numeric,
  uses_count       integer,
  tags_json        text,
  features_json    text,
  variations_json  text,
  created_at       timestamptz not null default now()
);

create table public.agent_configs (
  config_id      text primary key,
  agent_id       text not null unique,
  name           text not null,
  model          text not null,
  system_prompt  text not null,
  temperature    numeric not null check (temperature between 0 and 2),
  max_tokens     integer not null check (max_tokens > 0),
  is_enabled     boolean not null default true,
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------- agents & audit trail
create table public.agent_executions (
  execution_id     text primary key,
  agent_id         text not null,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  status           text not null check (status in ('RUNNING','COMPLETED','FAILED','PAUSED')),
  input_json       text not null,
  output_json      text,
  token_count      integer not null default 0 check (token_count >= 0),
  latency_ms       integer not null default 0 check (latency_ms >= 0),
  created_at       timestamptz not null default now()
);
create index agent_executions_org_idx on public.agent_executions (organization_id, agent_id, created_at desc);

create table public.audit_logs (
  audit_id         text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  user_id          text,
  action           text not null,
  resource         text not null,
  ip               text,
  user_agent       text,
  metadata_json    text,
  created_at       timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);

-- ---------------------------------------------------------------- updated_at triggers
create trigger organizations_updated_at before update on public.organizations for each row execute function public.set_updated_at();
create trigger users_updated_at         before update on public.users         for each row execute function public.set_updated_at();
create trigger leads_updated_at         before update on public.leads         for each row execute function public.set_updated_at();
create trigger campaigns_updated_at     before update on public.campaigns     for each row execute function public.set_updated_at();
create trigger clients_updated_at       before update on public.clients       for each row execute function public.set_updated_at();
create trigger projects_updated_at      before update on public.projects      for each row execute function public.set_updated_at();
create trigger agent_configs_updated_at before update on public.agent_configs for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- lock-down
do $$
declare t text;
begin
  foreach t in array array[
    'organizations','users','leads','lead_audits','lead_notes','campaigns','outreach_messages',
    'replies','meetings','proposals','clients','projects','tasks','invoices','templates',
    'agent_configs','agent_executions','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- The audit trail is append-only, even for the API's own service role.
revoke update, delete, truncate on table public.audit_logs from service_role;
