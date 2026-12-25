-- 023: centre payout as a percentage, a residential payout, and dated revisions of the rate.
-- Training payout per candidate = payout_percent % of the project's cost per candidate for the job role (editable as an amount).
-- Residential payout per candidate = residential_payout_percent % of the residential cost per candidate (editable as an amount).
-- A revision applies to batches that START on or after its effective date; earlier batches keep the old rate.

alter table public.training_centres
  add column if not exists payout_percent numeric(6,2) check (payout_percent is null or (payout_percent > 0 and payout_percent <= 100)),
  add column if not exists residential_payout_percent numeric(6,2) check (residential_payout_percent is null or (residential_payout_percent > 0 and residential_payout_percent <= 100));

alter table public.tc_job_roles
  add column if not exists residential_payout_default numeric(12,2),
  add column if not exists residential_payout_per_candidate numeric(12,2) check (residential_payout_per_candidate is null or residential_payout_per_candidate >= 0);

-- The automatic training payout is now the centre's % of the project's cost per candidate (100 % when no % is set).
create or replace function app.tc_payout_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cost numeric; v_pct numeric; v_default numeric;
begin
  select cost_per_candidate into v_cost from public.project_job_roles where id = new.job_role_id;
  select coalesce(payout_percent, 100) into v_pct from public.training_centres where id = new.tc_id;
  v_default := round(v_cost * coalesce(v_pct, 100) / 100, 2);
  new.payout_default := v_default;
  if tg_op = 'INSERT' then
    new.payout_per_candidate := coalesce(new.payout_per_candidate, v_default);
  end if;
  if new.payout_per_candidate is null or new.payout_per_candidate <= 0 then
    raise exception 'The payout per candidate must be more than zero';
  end if;
  return new;
end;
$$;

-- Dated revisions of a centre's payout rate, one row per job role of the centre.
create table if not exists public.tc_payout_revisions (
  id                              uuid primary key default gen_random_uuid(),
  tc_id                           uuid not null references public.training_centres(id) on delete cascade,
  tc_job_role_id                  uuid not null references public.tc_job_roles(id) on delete cascade,
  effective_from                  date not null,
  training_percent                numeric(6,2) check (training_percent is null or (training_percent > 0 and training_percent <= 100)),
  residential_percent             numeric(6,2) check (residential_percent is null or (residential_percent > 0 and residential_percent <= 100)),
  payout_per_candidate            numeric(12,2) not null check (payout_per_candidate > 0),
  residential_payout_per_candidate numeric(12,2) check (residential_payout_per_candidate is null or residential_payout_per_candidate >= 0),
  note                            text,
  created_by                      uuid default auth.uid() references public.profiles(id),
  created_at                      timestamptz not null default now(),
  unique (tc_job_role_id, effective_from)
);
create index if not exists tc_payout_revisions_tc_idx on public.tc_payout_revisions (tc_id, effective_from);
alter table public.tc_payout_revisions enable row level security;
drop policy if exists tc_payout_revisions_read on public.tc_payout_revisions;
drop policy if exists tc_payout_revisions_write on public.tc_payout_revisions;
create policy tc_payout_revisions_read on public.tc_payout_revisions for select to authenticated using (app.can_access_tc(tc_id));
create policy tc_payout_revisions_write on public.tc_payout_revisions for all to authenticated
  using (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)))
  with check (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)));
drop trigger if exists audit_tc_payout_revisions on public.tc_payout_revisions;
create trigger audit_tc_payout_revisions after insert or update or delete on public.tc_payout_revisions for each row execute function app.audit_row();

-- The payout that applies to a batch of this centre and job role starting on p_date: the latest revision on or before
-- that date, otherwise the original payout.
create or replace function public.tc_payout_for(p_tc_job_role uuid, p_date date)
returns table (payout_per_candidate numeric, residential_payout_per_candidate numeric, effective_from date)
language sql stable security invoker set search_path = public as $$
  select r.payout_per_candidate, r.residential_payout_per_candidate, r.effective_from
  from public.tc_payout_revisions r
  where r.tc_job_role_id = p_tc_job_role and r.effective_from <= p_date
  union all
  select j.payout_per_candidate, j.residential_payout_per_candidate, null::date
  from public.tc_job_roles j
  where j.id = p_tc_job_role
    and not exists (select 1 from public.tc_payout_revisions r where r.tc_job_role_id = p_tc_job_role and r.effective_from <= p_date)
  order by effective_from desc nulls last
  limit 1;
$$;
