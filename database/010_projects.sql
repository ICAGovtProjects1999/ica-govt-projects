-- 010_projects.sql
-- Why: Phase 2 stage 4 and 5. The AVP creates a project (from a won tender, or directly for a
-- work order). The work order gives a master target (for example 5,000 candidates) which is split
-- state-wise and job-role-wise (both required) and optionally district-wise, gender-wise,
-- caste-category-wise and BPL/APL-wise; each split must add up to the master target. Each job role
-- (trade) has theory, practical and OJT hours (OJT may be unpaid) and a per-hour rate, which gives
-- the cost per candidate. Batch billing is candidates x cost per candidate, paid in tranches that
-- are percentages of the batch billing. Head - Govt Projects approves or returns the project (never the
-- creator). A project cannot be submitted until it is complete. After approval, and even after
-- closure, it can still be edited (every change is in the audit log).
-- Design doc: section 3 (stages 4 to 6, billing milestones) and section 5 (project record).

-- the ICA entity (training partner) that runs the project and issues its invoices
alter table public.projects add column if not exists tp_id uuid references public.training_partners(id);
alter table public.projects
  add column if not exists tender_id      uuid unique references public.tenders(id),
  add column if not exists department     text,
  add column if not exists project_value  numeric(16,2) check (project_value is null or project_value >= 0),
  add column if not exists master_target integer check (master_target is null or master_target > 0),
  -- non_residential: training only. residential: every candidate stays at the centre.
  -- both: some candidates in a batch opt for the residential facility and some do not.
  add column if not exists stay_type text not null default 'non_residential' check (stay_type in ('non_residential','residential','both')),
  -- Training days = total hours (theory + practical + OJT) / hours_per_day, rounded up, plus holidays.
  add column if not exists hours_per_day numeric(4,1) not null default 8 check (hours_per_day > 0),
  add column if not exists approval_note  text,
  add column if not exists submitted_at   timestamptz;

-- Project code is generated: PRJ-<scheme>-<year>-<running number>.
create sequence if not exists public.project_code_seq;
create or replace function app.projects_set_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_scheme text;
begin
  if coalesce(new.code, '') = '' then
    select code into v_scheme from public.schemes where id = new.scheme_id;
    new.code := 'PRJ-' || coalesce(v_scheme, 'X') || '-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.project_code_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;
create trigger projects_code_trg before insert on public.projects
  for each row execute function app.projects_set_code();

-- ------------------------------------------------- allocation of the master target
-- State-wise targets live in project_states. Everything else is here. A split that is used must add
-- up to the master target (checked at submit; shown on screen while editing).
create table public.project_allocations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  dimension   text not null check (dimension in ('district','gender','caste','poverty','residential')),
  district_id uuid references public.districts(id),
  category    text,
  target      integer not null check (target >= 0),
  check ((dimension = 'district' and district_id is not null and category is null)
      or (dimension = 'residential' and district_id is null and category in ('Residential','Non-residential'))
      or (dimension = 'gender'   and district_id is null and category in ('Male','Female','Transgender'))
      or (dimension = 'caste'    and district_id is null and category in ('General','OBC','SC','ST','Minority','Other'))
      or (dimension = 'poverty'  and district_id is null and category in ('BPL','APL')))
);
create unique index project_allocations_uq on public.project_allocations (project_id, dimension, coalesce(district_id::text, category));

-- -------------------------------------------------------- job roles (trades)
-- Each job role has its own training hours. cost_per_candidate = payable hours x rate per hour;
-- OJT hours count only when ojt_paid is true (some schemes do not pay for OJT).
create table public.project_job_roles (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects(id) on delete cascade,
  trade_id         uuid not null references public.trades(id),
  target           integer not null check (target >= 0),
  theory_hours     numeric(7,2) not null default 0 check (theory_hours >= 0),
  practical_hours  numeric(7,2) not null default 0 check (practical_hours >= 0),
  ojt_hours        numeric(7,2) not null default 0 check (ojt_hours >= 0),
  ojt_paid         boolean not null default false,
  rate_per_hour    numeric(10,2) not null default 0 check (rate_per_hour >= 0),
  -- Holidays added to the training days of a residential batch (entered by the AVP).
  holiday_days     integer not null default 0 check (holiday_days >= 0),
  total_hours      numeric(8,2) generated always as (theory_hours + practical_hours + ojt_hours) stored,
  payable_hours    numeric(8,2) generated always as (theory_hours + practical_hours + case when ojt_paid then ojt_hours else 0 end) stored,
  cost_per_candidate numeric(14,2) generated always as ((theory_hours + practical_hours + case when ojt_paid then ojt_hours else 0 end) * rate_per_hour) stored,
  unique (project_id, trade_id)
);

-- ------------------------------------------------- residential rates by geography
-- The residential rate per candidate per day depends on where the centre is, e.g. Category 1: Ahmedabad 375,
-- Category 2: Mehsana 325, Category 3: Kheralu 250. A training centre picks the rate of its location.
-- Residential cost per candidate = training days x rate per day (see project_job_roles for the days).
create table public.project_residential_rates (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  category      text not null,
  location      text not null,
  rate_per_day  numeric(10,2) not null check (rate_per_day >= 0),
  unique (project_id, location)
);
create index project_residential_rates_project_idx on public.project_residential_rates (project_id);

-- A training centre says at creation whether it offers the residential facility. In a batch of 30, for
-- example, 15 candidates may take it and 15 not; that count is recorded per batch (batch module).
alter table public.training_centres add column if not exists offers_residential boolean not null default false;

-- ---------------------------------------------------------- billing tranches
-- Residential and mixed projects: residential cost per candidate = training days x residential rate per day (by location),
-- billed in its own tranches (component = 'residential').
-- Batch billing = candidates in the batch x cost per candidate. It is paid in tranches, each a
-- percentage of the batch billing (e.g. 30 / 30 / 40). Later the Billing module raises each tranche
-- per batch and drives the invoice and receipt flags (7 / 15 days to invoice, 30 / 90 days to receive).
create table public.project_tranches (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  seq         integer not null default 1,
  name        text not null,
  percent     numeric(5,2) not null check (percent > 0 and percent <= 100),
  -- Training and residential payments have different tranches; each component adds up to 100%.
  component   text not null default 'training' check (component in ('training','residential')),
  -- The payment milestone that makes this tranche due (e.g. 'Training completed'); null when not tied to one.
  -- The batch and training centre stages are mapped to it later, so the Billing module can raise the tranche
  -- for a batch when its centre reaches the milestone.
  milestone   text,
  -- The tranche falls due this many days after the milestone event happens for a batch (e.g. batch start date
  -- + 10 days, certification date + 0, handholding report submission + 7). The date is worked out per batch
  -- when the training centre records the event.
  offset_days integer not null default 0 check (offset_days >= 0),
  created_at  timestamptz not null default now()
);
create index project_tranches_project_idx on public.project_tranches (project_id);
create index project_allocations_project_idx on public.project_allocations (project_id);
create index project_job_roles_project_idx on public.project_job_roles (project_id);

create table public.project_documents (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete restrict,
  doc_type     text not null check (doc_type in ('work_order','agreement','approval_note','other')),
  doc_name     text,
  file_name    text not null,
  storage_path text not null,
  uploaded_by  uuid not null default auth.uid() references public.profiles(id),
  uploaded_at  timestamptz not null default now()
);
create index project_documents_project_idx on public.project_documents (project_id);

alter table public.project_allocations enable row level security;
alter table public.project_job_roles enable row level security;
alter table public.project_tranches enable row level security;
alter table public.project_residential_rates enable row level security;
alter table public.project_documents enable row level security;

-- ------------------------------------------------------------ readiness
create or replace function app.project_missing(p_project uuid)
returns text[]
language plpgsql stable security definer
set search_path = public
as $$
declare
  p public.projects%rowtype;
  v text[] := '{}';
  v_pct numeric;
  v_sum bigint;
  d text;
begin
  select * into p from public.projects where id = p_project;
  if p.work_order_no is null or p.work_order_date is null then v := array_append(v, 'work order number and date'); end if;
  if p.tp_id is null then v := array_append(v, 'the training partner (ICA entity) that runs and bills the project'); end if;
  if p.start_date is null or p.end_date is null then v := array_append(v, 'start and end dates'); end if;
  if coalesce(p.master_target, 0) <= 0 then
    v := array_append(v, 'master target (total number of candidates)');
  else
    select coalesce(sum(target), 0) into v_sum from public.project_states where project_id = p_project;
    if v_sum <> p.master_target then v := array_append(v, 'state-wise targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')'); end if;
    select coalesce(sum(target), 0) into v_sum from public.project_job_roles where project_id = p_project;
    if v_sum <> p.master_target then v := array_append(v, 'job role targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')'); end if;
    foreach d in array array['district','gender','caste','poverty','residential'] loop
      select coalesce(sum(target), 0) into v_sum from public.project_allocations where project_id = p_project and dimension = d;
      if v_sum > 0 and v_sum <> p.master_target then
        v := array_append(v, d || '-wise targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')');
      end if;
    end loop;
  end if;
  if exists (select 1 from public.project_job_roles where project_id = p_project and (payable_hours <= 0 or rate_per_hour <= 0)) then
    v := array_append(v, 'training hours and rate per hour for every job role');
  end if;
  select coalesce(sum(percent), 0) into v_pct from public.project_tranches where project_id = p_project and component = 'training';
  if v_pct <> 100 then v := array_append(v, 'training payment tranches adding up to 100 percent (now ' || v_pct || ')'); end if;
  if p.stay_type <> 'non_residential' then
    if not exists (select 1 from public.project_residential_rates where project_id = p_project) then
      v := array_append(v, 'at least one residential rate per day');
    end if;
    select coalesce(sum(percent), 0) into v_pct from public.project_tranches where project_id = p_project and component = 'residential';
    if v_pct <> 100 then v := array_append(v, 'residential payment tranches adding up to 100 percent (now ' || v_pct || ')'); end if;
  end if;
  return v;
end;
$$;

-- ---------------------------------------------- a split can never pass the master target
-- Whatever is entered for a state, job role, district, gender, caste category or BPL / APL cannot take that
-- split above the master target. (It must still equal the master target before the project is submitted.)
create or replace function app.project_cap_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_master integer; v_sum bigint; v_dim text;
begin
  select master_target into v_master from public.projects where id = new.project_id;
  if v_master is null then
    raise exception 'Enter the master target before allocating it';
  end if;
  if tg_table_name = 'project_states' then
    select coalesce(sum(target), 0) into v_sum from public.project_states where project_id = new.project_id;
    v_dim := 'State-wise';
  elsif tg_table_name = 'project_job_roles' then
    select coalesce(sum(target), 0) into v_sum from public.project_job_roles where project_id = new.project_id;
    v_dim := 'Job role';
  else
    select coalesce(sum(target), 0) into v_sum from public.project_allocations where project_id = new.project_id and dimension = new.dimension;
    v_dim := initcap(new.dimension) || '-wise';
  end if;
  if v_sum > v_master then
    raise exception '% total (%) cannot be more than the master target (%)', v_dim, v_sum, v_master;
  end if;
  return null;
end;
$$;
create or replace function app.project_tranche_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_sum numeric;
begin
  select coalesce(sum(percent), 0) into v_sum from public.project_tranches where project_id = new.project_id and component = new.component;
  if v_sum > 100 then
    raise exception '% payment tranches add up to % percent; they cannot be more than 100', new.component, v_sum;
  end if;
  return null;
end;
$$;
create trigger project_tranches_cap after insert or update on public.project_tranches for each row execute function app.project_tranche_cap();
create trigger project_states_cap after insert or update on public.project_states for each row execute function app.project_cap_check();
create trigger project_job_roles_cap after insert or update on public.project_job_roles for each row execute function app.project_cap_check();
create trigger project_allocations_cap after insert or update on public.project_allocations for each row execute function app.project_cap_check();

-- --------------------------------------------------------- status rules
-- Workflow:
--  draft -> pending_approval : the AVP who created it, once complete (project_missing is empty)
--  pending_approval -> active : Head - Govt Projects only, never the creator
--  pending_approval -> draft  : Head - Govt Projects returns it with a note
--  active -> closed           : Head - Govt Projects
-- Details (and the target split, job roles, tranches, partners) can be edited in draft, after approval
-- and after closure, by the AVP, and by Head - Govt Projects once the project is active or closed. They are locked
-- only while the project waits for approval, so the approver reviews a stable record. Every edit is
-- in the audit log.
create or replace function app.projects_approval_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := app.is_admin();
  v_avp   boolean := app.has_role('ZONE_COMMANDER');
  v_cols  text[] := array['status','approved_by','approved_at','approval_note','submitted_at','updated_at'];
  v_missing text[];
begin
  if (to_jsonb(new) - v_cols) is distinct from (to_jsonb(old) - v_cols) then
    if old.status = 'pending_approval' then
      raise exception 'The project is waiting for approval. It can be edited again once it is returned or approved';
    end if;
    if v_admin and not v_avp and old.status = 'draft' then
      raise exception 'Head - Govt Projects does not edit a draft project';
    end if;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'draft' and new.status = 'pending_approval' then
      if new.created_by <> auth.uid() then raise exception 'Only the AVP who created the project can submit it'; end if;
      v_missing := app.project_missing(new.id);
      if array_length(v_missing, 1) > 0 then
        raise exception 'Project is not complete. Missing: %', array_to_string(v_missing, '; ');
      end if;
      new.submitted_at := now();
      new.approval_note := null;
    elsif old.status = 'pending_approval' and new.status = 'active' then
      if not v_admin then raise exception 'Only Head - Govt Projects can approve a project'; end if;
      if new.created_by = auth.uid() then raise exception 'A project cannot be approved by the person who created it'; end if;
      new.approved_by := auth.uid();
      new.approved_at := now();
    elsif old.status = 'pending_approval' and new.status = 'draft' then
      if not v_admin then raise exception 'Only Head - Govt Projects can return a project'; end if;
      if coalesce(new.approval_note, '') = '' then raise exception 'Give a reason when returning a project'; end if;
    elsif old.status = 'active' and new.status = 'closed' then
      if not v_admin then raise exception 'Only Head - Govt Projects can close a project'; end if;
    else
      raise exception 'Invalid status change: % to %', old.status, new.status;
    end if;
  end if;
  return new;
end;
$$;

-- --------------------------------------------------------------- policies
drop policy if exists projects_admin_write on public.projects;
drop policy if exists projects_zone_insert on public.projects;
drop policy if exists projects_zone_update on public.projects;

-- The creator can always read the row, so insert ... returning works (the helper function cannot see a row
-- that is being inserted in the same statement).
drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects
  for select to authenticated using (created_by = auth.uid() or app.can_access_project(id));

-- Admin updates (approve, return, close, and edit after approval); the guard stops edits to a draft or pending project.
create policy projects_admin_update on public.projects
  for update to authenticated using (app.is_admin()) with check (app.is_admin());

-- A new project is always a draft created by an AVP; a won tender must be one the AVP can act on.
create policy projects_zone_insert on public.projects
  for insert to authenticated
  with check (
    app.has_role('ZONE_COMMANDER') and created_by = auth.uid() and status = 'draft'
    and (tender_id is null or (
         app.can_decide_tender(tender_id)
         and exists (select 1 from public.tenders t where t.id = tender_id and t.status = 'won')))
  );
-- The creating AVP edits and submits; other AVPs with access to the project edit it once it is active or closed.
create policy projects_zone_update on public.projects
  for update to authenticated
  using (app.has_role('ZONE_COMMANDER')
         and ((created_by = auth.uid() and status in ('draft','active','closed'))
              or (status in ('active','closed') and app.can_access_project(id))))
  with check (app.has_role('ZONE_COMMANDER')
         and status in ('draft','pending_approval','active','closed'));

-- Who may change the parts of a project (states, split, job roles, tranches, partners).
create or replace function app.project_can_edit(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project and p.status <> 'pending_approval'
      and ((app.has_role('ZONE_COMMANDER')
            and (p.created_by = auth.uid() or (p.status in ('active','closed') and app.can_access_project(p.id))))
        or (app.is_admin() and p.status in ('active','closed')))
  );
$$;

drop policy if exists project_states_admin_write on public.project_states;
drop policy if exists project_states_zone_write on public.project_states;
create policy project_states_edit on public.project_states
  for all to authenticated
  using (app.project_can_edit(project_id))
  with check (app.project_can_edit(project_id) and app.in_state_scope(state_id));

create policy project_allocations_read on public.project_allocations
  for select to authenticated using (app.can_access_project(project_id));
create policy project_allocations_edit on public.project_allocations
  for all to authenticated using (app.project_can_edit(project_id)) with check (app.project_can_edit(project_id));
create policy project_job_roles_read on public.project_job_roles
  for select to authenticated using (app.can_access_project(project_id));
create policy project_job_roles_edit on public.project_job_roles
  for all to authenticated using (app.project_can_edit(project_id)) with check (app.project_can_edit(project_id));
create policy project_residential_rates_read on public.project_residential_rates
  for select to authenticated using (app.can_access_project(project_id));
create policy project_residential_rates_edit on public.project_residential_rates
  for all to authenticated using (app.project_can_edit(project_id)) with check (app.project_can_edit(project_id));
create policy project_tranches_read on public.project_tranches
  for select to authenticated using (app.can_access_project(project_id));
create policy project_tranches_edit on public.project_tranches
  for all to authenticated using (app.project_can_edit(project_id)) with check (app.project_can_edit(project_id));

drop policy if exists project_tps_admin_write on public.project_tps;
drop policy if exists project_tps_zone_write on public.project_tps;
create policy project_tps_edit on public.project_tps
  for all to authenticated using (app.project_can_edit(project_id)) with check (app.project_can_edit(project_id));

create policy project_documents_read on public.project_documents
  for select to authenticated using (app.can_access_project(project_id));
create policy project_documents_insert on public.project_documents
  for insert to authenticated
  with check (app.has_any_role(array['ZONE_COMMANDER','ACCOUNTS']) and app.can_access_project(project_id));

-- ----------------------------------------------------------- notifications
-- Project notifications carry project_id so the bell can open the project.
alter table public.notifications add column if not exists project_id uuid references public.projects(id) on delete cascade;

create or replace function app.notify_roles_project(p_roles text[], p_project uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, project_id, kind, message)
  select distinct us.user_id, p_project, p_kind, p_message
  from public.user_scopes us join public.profiles pr on pr.id = us.user_id
  where us.role_code = any(p_roles) and pr.is_active;
$$;
create or replace function app.notify_user_project(p_user uuid, p_project uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, project_id, kind, message)
  select p_user, p_project, p_kind, p_message from public.profiles where id = p_user and is_active;
$$;

create or replace function app.projects_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text := new.code || ' - ' || new.name;
begin
  if new.status is distinct from old.status then
    if new.status = 'pending_approval' then
      perform app.notify_roles_project(array['HO_ADMIN'], new.id, 'approval_needed', 'Project ' || v_label || ' is waiting for your approval.');
    elsif new.status = 'active' then
      perform app.notify_user_project(new.created_by, new.id, 'info', 'Project approved: ' || v_label || '.');
      perform app.notify_roles_project(array['ACCOUNTS','BD'], new.id, 'info', 'Project approved: ' || v_label || '. Billing milestones are now set.');
    elsif new.status = 'draft' and old.status = 'pending_approval' then
      perform app.notify_user_project(new.created_by, new.id, 'action', 'Project returned: ' || v_label || '. Reason: ' || coalesce(new.approval_note, '-'));
    elsif new.status = 'closed' then
      perform app.notify_roles_project(array['ACCOUNTS'], new.id, 'info', 'Project closed: ' || v_label || '.');
    end if;
  end if;
  return new;
end;
$$;
create trigger projects_notify_trg after update on public.projects
  for each row execute function app.projects_notify();

-- ------------------------------------------------------------------ audit
create trigger audit_project_allocations after insert or update or delete on public.project_allocations for each row execute function app.audit_row();
create trigger audit_project_job_roles   after insert or update or delete on public.project_job_roles   for each row execute function app.audit_row();
create trigger audit_project_residential_rates after insert or update or delete on public.project_residential_rates for each row execute function app.audit_row();
create trigger audit_project_tranches    after insert or update or delete on public.project_tranches    for each row execute function app.audit_row();
create trigger audit_project_documents  after insert or update or delete on public.project_documents  for each row execute function app.audit_row();
