-- 020: standard training hours on each job role (trade). The project form copies them when the job role is chosen; they can still be changed per project.
alter table public.trades add column if not exists theory_hours    numeric(7,2) not null default 0 check (theory_hours >= 0);
alter table public.trades add column if not exists practical_hours numeric(7,2) not null default 0 check (practical_hours >= 0);
alter table public.trades add column if not exists ojt_hours       numeric(7,2) not null default 0 check (ojt_hours >= 0);
