-- Templates become each organization's own service packages (what the agency sells, its base
-- price and what is included). The previous built-in catalogue was demo data with invented
-- prices and features; it is removed. Rows without an owner cannot be attributed and are dropped.

alter table public.templates
  add column organization_id text references public.organizations(org_id) on delete cascade,
  add column updated_at timestamptz not null default now();

delete from public.templates where organization_id is null;

alter table public.templates alter column organization_id set not null;

create index templates_org_idx on public.templates (organization_id, created_at desc);
create trigger templates_updated_at before update on public.templates for each row execute function public.set_updated_at();
