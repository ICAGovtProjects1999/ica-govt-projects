-- 021: sectors (master list), a sector and a version on each job role (trade), and the version kept on each project job role.
create table if not exists public.sectors (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sectors enable row level security;
drop policy if exists sectors_read on public.sectors;
drop policy if exists sectors_admin_write on public.sectors;
create policy sectors_read on public.sectors for select to authenticated using (true);
create policy sectors_admin_write on public.sectors for all to authenticated using (app.is_admin()) with check (app.is_admin());
drop trigger if exists sectors_touch on public.sectors;
create trigger sectors_touch before update on public.sectors for each row execute function app.touch_updated_at();

alter table public.trades add column if not exists sector_id uuid references public.sectors(id);
alter table public.trades add column if not exists version text;
alter table public.project_job_roles add column if not exists version text;
