-- OpenStreetMap as a free discovery source (Increment 4a.1, founder decision 4 Dec 2026).
--
-- Google Places needs a billing account, which the founder does not have yet. Each saved search
-- now names its source. OpenStreetMap data is open (ODbL): name, type, address, website, phone
-- and email may be stored with attribution "© OpenStreetMap contributors".

alter table public.discovery_searches
  add column source text not null default 'osm' check (source in ('osm', 'google'));

-- The same business found again by OpenStreetMap is a duplicate, like a repeated Google place.
-- Format: "node/123", "way/456" or "relation/789".
alter table public.leads add column osm_id text;
create unique index leads_org_osm_unique on public.leads (organization_id, osm_id)
  where osm_id is not null;
