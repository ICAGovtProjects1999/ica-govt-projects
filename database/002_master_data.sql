-- 002_master_data.sql
-- Why: reference lists (zones, states, districts, trades, schemes) that every
-- project, centre and batch points to. Everyone signed in can read them;
-- only Head - Govt Projects can change them. Zones are defined by ICA (a zone groups
-- several states under one Zone Commander), so they start empty.
-- Design doc: section 5 (Data model, master lists).

create table public.zones (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.states (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- e.g. AP, KA, used in ICA-PMV-<state>-<district> codes
  name        text not null,
  zone_id     uuid references public.zones(id) on delete set null,
  is_pilot    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index states_zone_idx on public.states (zone_id);

create table public.districts (
  id          uuid primary key default gen_random_uuid(),
  state_id    uuid not null references public.states(id) on delete cascade,
  code        text not null,                 -- e.g. ELURU
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (state_id, code)
);

create table public.trades (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.schemes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- PMV, DDUGKY, PMKVY ...
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- RLS on every table, in this same migration.
alter table public.zones     enable row level security;
alter table public.states    enable row level security;
alter table public.districts enable row level security;
alter table public.trades    enable row level security;
alter table public.schemes   enable row level security;

create policy zones_read     on public.zones     for select to authenticated using (true);
create policy states_read    on public.states    for select to authenticated using (true);
create policy districts_read on public.districts for select to authenticated using (true);
create policy trades_read    on public.trades    for select to authenticated using (true);
create policy schemes_read   on public.schemes   for select to authenticated using (true);

create policy zones_admin_write     on public.zones     for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy states_admin_write    on public.states    for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy districts_admin_write on public.districts for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy trades_admin_write    on public.trades    for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy schemes_admin_write   on public.schemes   for all to authenticated using (app.is_admin()) with check (app.is_admin());

create trigger zones_touch     before update on public.zones     for each row execute function app.touch_updated_at();
create trigger states_touch    before update on public.states    for each row execute function app.touch_updated_at();
create trigger districts_touch before update on public.districts for each row execute function app.touch_updated_at();
create trigger trades_touch    before update on public.trades    for each row execute function app.touch_updated_at();
create trigger schemes_touch   before update on public.schemes   for each row execute function app.touch_updated_at();
