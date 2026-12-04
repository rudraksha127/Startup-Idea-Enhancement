-- Daily lead discovery (Increment 4a).
--
-- Saved searches ("dentist" in "Vijay Nagar, Indore") are run by the API once a day through the
-- official Google Places API (New). Per D-places-storage only the place ID, name, type and city of
-- a new business become a lead; everything else Google returns is used in memory only.

alter table public.organizations
  add column discovery_daily_searches integer not null default 3
    check (discovery_daily_searches between 1 and 20);

-- ---------------------------------------------------------------- saved searches
create table public.discovery_searches (
  search_id        text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  query            text not null check (length(query) between 2 and 120),
  city             text not null check (length(city) between 2 and 120),
  active           boolean not null default true,
  -- Google's token for the next page of this search; null = start from the first page.
  next_page_token  text,
  last_run_at      timestamptz,
  created_by       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index discovery_searches_org_unique on public.discovery_searches (organization_id, lower(query), lower(city));
create trigger discovery_searches_updated_at before update on public.discovery_searches
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- runs (one per search per day)
create table public.discovery_runs (
  run_id           text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  search_id        text references public.discovery_searches(search_id) on delete set null,
  -- Snapshot, so the history still reads correctly after a search is deleted.
  query            text not null,
  city             text not null,
  -- The day in Asia/Kolkata this run belongs to.
  run_date         date not null,
  trigger          text not null default 'schedule' check (trigger in ('schedule', 'manual')),
  status           text not null check (status in ('running', 'completed', 'failed', 'skipped')),
  found            integer not null default 0,
  new_leads        integer not null default 0,
  duplicates       integer not null default 0,
  audited          integer not null default 0,
  no_website       integer not null default 0,
  errors           integer not null default 0,
  error            text,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  -- The daily slot: a search is run (and Google billed) at most once a day.
  unique (search_id, run_date)
);
create index discovery_runs_org_idx on public.discovery_runs (organization_id, started_at desc);

-- ---------------------------------------------------------------- daily summary claim
create table public.discovery_days (
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  run_date         date not null,
  summary_sent_at  timestamptz,
  primary key (organization_id, run_date)
);

alter table public.discovery_searches enable row level security;
alter table public.discovery_runs enable row level security;
alter table public.discovery_days enable row level security;
revoke all on table public.discovery_searches from anon, authenticated;
revoke all on table public.discovery_runs from anon, authenticated;
revoke all on table public.discovery_days from anon, authenticated;
