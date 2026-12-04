-- Contact details for leads, with where each one came from (Increment 4b, decision D-contacts).
--
-- Contacts come only from what a business publishes itself: mailto:/tel:/WhatsApp links and
-- visible text on its own website (home page and one contact page), or the OpenStreetMap listing.
-- Nothing is guessed. Contacts on the organization's suppression list are never stored.

create table public.lead_contacts (
  contact_id       text primary key,
  organization_id  text not null references public.organizations(org_id) on delete cascade,
  lead_id          text not null references public.leads(lead_id) on delete cascade,
  kind             text not null check (kind in ('email', 'phone')),
  -- Normalised like the dedupe keys and the suppression list (normalize.ts).
  value            text not null check (length(value) between 3 and 254),
  -- As written on the source page.
  display          text not null check (length(display) between 1 and 254),
  -- The phone number was published as a WhatsApp link (wa.me / api.whatsapp.com).
  whatsapp         boolean not null default false,
  -- info@, contact@, sales@ …: a business mailbox rather than a person's own address.
  role_address     boolean not null default false,
  source           text not null check (source in ('business_website', 'openstreetmap')),
  -- The page the contact was found on (a page of the business's own site, or its OSM element).
  source_url       text not null check (length(source_url) <= 500),
  found_at         timestamptz not null default now(),
  unique (lead_id, kind, value)
);
create index lead_contacts_org_lead_idx on public.lead_contacts (organization_id, lead_id);

-- When the business's website was last checked for contacts (null = never).
alter table public.leads add column contacts_checked_at timestamptz;

-- Daily discovery: how many of the run's new leads have at least one stored contact.
alter table public.discovery_runs add column with_contacts integer not null default 0;

alter table public.lead_contacts enable row level security;
revoke all on table public.lead_contacts from anon, authenticated;
