-- Durable idempotency for inbound webhooks (Increment 2).
--
-- A webhook event is recorded in the SAME transaction as the state change it causes, so:
--   * a redelivered event (Stripe retries, replays inside the signature window) is applied once,
--     across restarts and across API instances;
--   * if applying the event fails, the record rolls back too and the provider's retry is processed.

create table public.processed_webhook_events (
  provider      text not null check (provider in ('stripe', 'n8n')),
  event_id      text not null,
  event_type    text,
  processed_at  timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table public.processed_webhook_events enable row level security;
revoke all on public.processed_webhook_events from anon, authenticated;
