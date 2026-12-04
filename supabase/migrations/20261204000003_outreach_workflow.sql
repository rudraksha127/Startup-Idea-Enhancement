-- Outreach with human approval and an opt-out list (Increment 3.8).
--
-- AgencyOS still has NO send path. A message goes Draft -> Pending_Approval -> Approved, then the
-- founder sends it from their own mailbox / WhatsApp and records it as Sent. Replies are logged
-- by hand. Every step checks the suppression list (DPDP Act 2023, TRAI TCCCPR opt-outs).

-- ---------------------------------------------------------------- suppression list
create table public.suppressions (
  suppression_id   text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  kind             text not null check (kind in ('email', 'phone')),
  -- Normalised: lower-case email, or E.164-style phone (normalize.ts).
  value            text not null check (length(value) between 3 and 254),
  reason           text not null default '',
  source           text not null default 'manual' check (source in ('manual', 'reply')),
  created_by       text,
  created_at       timestamptz not null default now(),
  unique (organization_id, kind, value)
);
alter table public.suppressions enable row level security;

-- ---------------------------------------------------------------- outreach messages
-- Rows written by the old code paths ('Queued' meant nothing: no sender existed) go back for review.
update public.outreach_messages set status = 'Pending_Approval' where status = 'Queued';

alter table public.outreach_messages drop constraint if exists outreach_messages_status_check;
alter table public.outreach_messages
  add constraint outreach_messages_status_check
  check (status in ('Draft', 'Pending_Approval', 'Approved', 'Rejected', 'Sent', 'Replied'));

alter table public.outreach_messages alter column campaign_id drop not null;
alter table public.outreach_messages
  add column recipient       text,
  add column created_by      text,
  add column approved_by     text,
  add column approved_at     timestamptz,
  add column rejected_reason text,
  add column updated_at      timestamptz not null default now();

-- Approval is recorded with who and when; an approved or sent message always has both.
-- NOT VALID: enforced for every new or changed row, without failing on legacy rows.
alter table public.outreach_messages
  add constraint outreach_messages_approval_check
  check (status not in ('Approved', 'Sent', 'Replied') or (approved_by is not null and approved_at is not null)) not valid;
alter table public.outreach_messages
  add constraint outreach_messages_sent_check
  check (status not in ('Sent', 'Replied') or sent_at is not null) not valid;

create index outreach_messages_status_idx on public.outreach_messages (organization_id, status, created_at desc);
create trigger outreach_messages_updated_at before update on public.outreach_messages
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- replies
alter table public.replies add column message_id text;
create index replies_message_idx on public.replies (organization_id, message_id);
