-- 012_batches.sql
-- Why: a batch is where a training centre runs one job role of a project for a group of candidates. The
-- training centre records the dates that make payment tranches fall due (start, end, certification,
-- placement submission, handholding submission), and how many candidates opted for the residential
-- facility. Billing (013) is generated from these. Design doc: section 3 (batch stage) and billing.

alter table public.training_centres add column if not exists location text;  -- city / town; matched with the project's residential rate locations
alter table public.projects
  add column if not exists billing_dept_name  text,
  add column if not exists billing_account_no text,
  add column if not exists billing_pan        text,
  add column if not exists billing_tan        text,
  add column if not exists billing_gst        text;

create sequence if not exists public.batch_code_seq;

alter table public.projects add column if not exists resume_status text;

create table public.batches (
  id                          uuid primary key default gen_random_uuid(),
  code                        text not null unique,
  project_id                  uuid not null references public.projects(id),
  tc_id                       uuid not null references public.training_centres(id),
  job_role_id                 uuid not null references public.project_job_roles(id),
  candidates                  integer not null check (candidates > 0),
  residential_candidates      integer not null default 0 check (residential_candidates >= 0),
  start_date                  date not null,
  end_date                    date not null,
  certification_date          date,
  placement_submission_date   date,
  handholding_submission_date date,
  assessment_date             date,
  on_hold                     boolean not null default false,   -- the only status set by hand; the rest follow the dates and billing
  created_by                  uuid not null default auth.uid() references public.profiles(id),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  check (end_date >= start_date),
  check (residential_candidates <= candidates)
);
create index batches_project_idx on public.batches (project_id);
create index batches_tc_idx on public.batches (tc_id);
alter table public.batches enable row level security;

-- Rules a batch must follow (checked on insert and update).
create or replace function app.batches_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.projects%rowtype; tc public.training_centres%rowtype;
begin
  if tg_op = 'INSERT' and coalesce(new.code, '') = '' then
    new.code := 'B-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.batch_code_seq')::text, 5, '0');
  end if;
  if tg_op = 'UPDATE' and (new.project_id, new.tc_id, new.job_role_id) is distinct from (old.project_id, old.tc_id, old.job_role_id) then
    raise exception 'The project, centre and job role of a batch cannot be changed';
  end if;
  select * into p from public.projects where id = new.project_id;
  select * into tc from public.training_centres where id = new.tc_id;
  if tg_op = 'INSERT' and not tc.is_active then raise exception 'This centre is closed. Batches can be created only at an active centre'; end if;
  if tg_op = 'INSERT' and not (p.status = 'active' or (p.status in ('revising','pending_approval') and p.resume_status = 'active')) then raise exception 'Batches can be created only for an approved (active) project'; end if;
  if not exists (select 1 from public.project_job_roles j where j.id = new.job_role_id and j.project_id = new.project_id) then
    raise exception 'The job role does not belong to this project';
  end if;
  if not exists (select 1 from public.tc_projects x where x.tc_id = new.tc_id and x.project_id = new.project_id) then
    raise exception 'This centre is not mapped to the project';
  end if;
  if not exists (select 1 from public.tc_job_roles x where x.tc_id = new.tc_id and x.job_role_id = new.job_role_id) then
    raise exception 'This centre is not set up to run this job role. The AVP adds the job role to the centre first';
  end if;
  if new.residential_candidates > 0 and not (tc.offers_residential and p.stay_type <> 'non_residential') then
    raise exception 'Residential candidates need a residential project and a centre that offers the residential facility';
  end if;
  if p.stay_type = 'residential' and new.residential_candidates <> new.candidates then
    raise exception 'In a residential project every candidate of the batch is residential';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger batches_guard_trg before insert or update on public.batches
  for each row execute function app.batches_guard();

-- Who sees a batch: anyone with access to its training centre (this includes the AVP of the zone).
create policy batches_read on public.batches
  for select to authenticated using (app.can_access_tc(tc_id));
-- Created and edited by the centre's own team or the AVP.
create policy batches_insert on public.batches
  for insert to authenticated
  with check (app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(tc_id) and created_by = auth.uid());
create policy batches_update on public.batches
  for update to authenticated
  using (app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(tc_id))
  with check (app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(tc_id));

create trigger audit_batches after insert or update or delete on public.batches for each row execute function app.audit_row();

-- A TC user can read the project master data a batch needs (project, job roles, residential rates) without
-- seeing the whole project: they are readable through can_access_project, which already includes users with TC scope
-- on a mapped TP's centres.
