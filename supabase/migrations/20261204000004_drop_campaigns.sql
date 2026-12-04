-- Increment 3.10: drop campaigns (founder decision, 4 Dec 2026).
--
-- Campaigns carried stored counters (sent, open rate, reply rate, meetings) that nothing measured,
-- and no screen used them after Inc 3.8. Outreach is tracked per message in outreach_messages,
-- and analytics are computed from those rows. Since Inc 3.8 every new message has campaign_id
-- null, so the column and the table go.

drop index if exists public.outreach_messages_org_idx;
alter table public.outreach_messages drop column if exists campaign_id;
create index if not exists outreach_messages_org_created_idx
  on public.outreach_messages (organization_id, created_at desc);

drop table if exists public.campaigns;
