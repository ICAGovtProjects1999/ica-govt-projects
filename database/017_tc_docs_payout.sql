-- 017_tc_docs_payout.sql
-- Why: (1) a centre's papers (rent agreement, electricity bill, centre drawing, others) are kept with the centre;
-- (2) the payout to a centre is worked out automatically when the centre is set up: an amount per candidate for each
-- job role it runs, starting from the project's cost per candidate and split over the SAME tranches as the project
-- (percent, milestone and days come from project_tranches). The AVP of the zone can edit the amount; changes are in the audit log.
-- Run after 016.

-- ------------------------------------------------------------------ documents
create table public.tc_documents (
  id           uuid primary key default gen_random_uuid(),
  tc_id        uuid not null references public.training_centres(id) on delete cascade,
  doc_type     text not null check (doc_type in ('rent_agreement','electricity_bill','centre_drawing','other')),
  doc_name     text,
  file_name    text not null,
  storage_path text not null,
  uploaded_by  uuid default auth.uid() references public.profiles(id),
  uploaded_at  timestamptz not null default now()
);
create index tc_documents_tc_idx on public.tc_documents (tc_id);
alter table public.tc_documents enable row level security;
create policy tc_documents_read on public.tc_documents for select to authenticated using (app.can_access_tc(tc_id));
create policy tc_documents_write on public.tc_documents for all to authenticated
  using (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)))
  with check (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)));
create trigger audit_tc_documents after insert or update or delete on public.tc_documents for each row execute function app.audit_row();

-- ------------------------------------------------------------------- payout
-- The payout starts at the project's cost per candidate for the job role (payout_default) and is split over the project's
-- training tranches automatically. The AVP of the zone can edit the amount when needed; the default stays visible so an
-- edited payout is easy to spot, and every change is in the audit log.
alter table public.tc_job_roles
  add column payout_default     numeric(12,2),
  add column payout_per_candidate numeric(12,2) check (payout_per_candidate is null or payout_per_candidate >= 0);

create or replace function app.tc_payout_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cost numeric;
begin
  if tg_op = 'INSERT' then
    select cost_per_candidate into v_cost from public.project_job_roles where id = new.job_role_id;
    new.payout_default := v_cost;
    new.payout_per_candidate := coalesce(new.payout_per_candidate, v_cost);
  else
    new.payout_default := old.payout_default;
  end if;
  if new.payout_per_candidate is null or new.payout_per_candidate <= 0 then
    raise exception 'The payout per candidate must be more than zero';
  end if;
  return new;
end;
$$;
create trigger tc_payout_guard_trg before insert or update on public.tc_job_roles
  for each row execute function app.tc_payout_guard();

-- The payout of a centre split over the project's tranches. Nothing is typed twice: change a project tranche
-- and this schedule follows. Only the training tranches carry the payout.
create or replace view public.tc_payout_schedule with (security_invoker = true) as
select tj.id as tc_job_role_id, tj.tc_id, jr.project_id, tj.job_role_id, tj.payout_per_candidate,
       pt.seq, pt.name as tranche_name, pt.percent, pt.milestone, pt.offset_days,
       round(tj.payout_per_candidate * pt.percent / 100, 2) as payout_per_candidate_tranche
from public.tc_job_roles tj
join public.project_job_roles jr on jr.id = tj.job_role_id
join public.project_tranches pt on pt.project_id = jr.project_id and pt.component = 'training';
