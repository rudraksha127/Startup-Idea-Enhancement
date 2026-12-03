-- Lead pipeline (decision D-stages) and deterministic dedupe keys.
--
-- * `stage` replaces `qualification_status`. Stages: Prospect → Qualified → Interested → Meeting →
--   Requirements → Proposal → Negotiation → Won / Lost. Allowed moves are enforced in the API
--   (stages.ts); the CHECK keeps any other value out of the table.
-- * Every stage change is recorded in lead_stage_events (append-only) for funnel analytics.
-- * Dedupe keys are computed by the API (normalize.ts) and enforced here with partial unique
--   indexes, so two concurrent inserts of the same business cannot both succeed.
-- * converted_client_id makes lead -> client conversion idempotent.

alter table public.leads
  add column stage                text,
  add column contact_name         text,
  add column email                text,
  add column domain               text,
  add column phone_normalized     text,
  add column lost_reason          text,
  add column converted_client_id  text;

update public.leads set stage = case qualification_status
  when 'Qualified'    then 'Qualified'
  when 'Proposal'     then 'Proposal'
  when 'Converted'    then 'Won'
  when 'Disqualified' then 'Lost'
  else 'Prospect'
end;

alter table public.leads
  alter column stage set default 'Prospect',
  alter column stage set not null,
  add constraint leads_stage_check check (stage in
    ('Prospect','Qualified','Interested','Meeting','Requirements','Proposal','Negotiation','Won','Lost'));

alter table public.leads drop column qualification_status;

create unique index leads_org_domain_unique on public.leads (organization_id, domain) where domain is not null;
create unique index leads_org_phone_unique  on public.leads (organization_id, phone_normalized) where phone_normalized is not null;
create unique index leads_org_email_unique  on public.leads (organization_id, lower(email)) where email is not null;
create index leads_org_stage_idx on public.leads (organization_id, stage);

create table public.lead_stage_events (
  event_id         text primary key,
  lead_id          text not null,
  organization_id  text not null,
  from_stage       text,
  to_stage         text not null,
  changed_by       text,
  reason           text,
  created_at       timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(lead_id, organization_id) on delete cascade
);
create index lead_stage_events_org_idx on public.lead_stage_events (organization_id, created_at desc);
create index lead_stage_events_lead_idx on public.lead_stage_events (organization_id, lead_id, created_at);

alter table public.lead_stage_events enable row level security;
revoke all on public.lead_stage_events from anon, authenticated;
revoke update, truncate on public.lead_stage_events from service_role;
