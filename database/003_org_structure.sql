-- 003_org_structure.sql
-- Why: the chain of records the rest of the system hangs off:
-- scheme -> project -> TP (mapped to project) -> TC. Includes the scope
-- helper functions that decide who sees which state, TP, TC and project,
-- and the project approval rule agreed for stage 4 (an AVP / Zone Commander
-- creates the project, Head - Govt Projects approves it, and nobody approves their own).
-- Design doc: sections 2, 3 (stages 4 to 6) and 5.

-- ------------------------------------------------------------ scope helpers
create or replace function app.has_global_scope()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_scopes us
    join public.profiles p on p.id = us.user_id
    where us.user_id = auth.uid() and us.scope_type = 'global' and p.is_active
  );
$$;

create or replace function app.has_scope(p_type text, p_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_scopes us
    join public.profiles p on p.id = us.user_id
    where us.user_id = auth.uid() and us.scope_type = p_type and us.scope_id = p_id and p.is_active
  );
$$;

-- Global, or a state scope for this state, or a zone scope for the zone it belongs to.
create or replace function app.in_state_scope(p_state uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_global_scope()
      or app.has_scope('state', p_state)
      or exists (
           select 1 from public.states s
           where s.id = p_state and s.zone_id is not null and app.has_scope('zone', s.zone_id)
         );
$$;

-- ------------------------------------------------------ training partners
create table public.training_partners (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  legal_name   text,
  short_code   text,                     -- used in invoice numbers, e.g. ICAES
  address      text,
  city         text,
  state_name   text,
  pincode      text,
  email        text,
  phone        text,
  authorised_signatory text,
  pan          text,
  gst          text,
  tan          text,
  cin          text,
  -- bank details printed on the invoices
  bank_account_holder text,
  bank_name    text,
  bank_branch  text,
  bank_address text,
  bank_account_no text,
  bank_account_type text check (bank_account_type is null or bank_account_type in ('current','savings','cash_credit')),
  bank_ifsc    text,
  bank_micr    text,
  bank_swift   text,
  bank_upi     text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint tp_pan_format check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint tp_ifsc_format check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  constraint tp_gst_format check (gst is null or gst ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
);

-- ------------------------------------------------------- training centres
create table public.training_centres (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null,
  tp_id        uuid not null references public.training_partners(id),
  state_id     uuid not null references public.states(id),
  district_id  uuid references public.districts(id),
  address      text,
  latitude     numeric(9,6),
  longitude    numeric(9,6),
  capacity     integer check (capacity is null or capacity >= 0),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index training_centres_tp_idx    on public.training_centres (tp_id);
create index training_centres_state_idx on public.training_centres (state_id);

-- Can the signed-in user see this TP?
create or replace function app.can_access_tp(p_tp uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_global_scope()
      or app.has_scope('tp', p_tp)
      or exists (
           select 1 from public.training_centres tc
           where tc.tp_id = p_tp
             and (app.has_scope('tc', tc.id) or app.in_state_scope(tc.state_id))
         );
$$;

-- Can the signed-in user see this TC?
create or replace function app.can_access_tc(p_tc uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_global_scope()
      or app.has_scope('tc', p_tc)
      or exists (
           select 1 from public.training_centres tc
           where tc.id = p_tc
             and (app.has_scope('tp', tc.tp_id) or app.in_state_scope(tc.state_id))
         );
$$;

-- ----------------------------------------------------------------- projects
create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  scheme_id     uuid not null references public.schemes(id),
  code          text not null unique,
  name          text not null,
  work_order_no text,
  work_order_date date,
  start_date    date,
  end_date      date,
  payment_terms text,
  status        text not null default 'draft'
                check (status in ('draft','pending_approval','active','closed')),
  created_by    uuid not null default auth.uid() references public.profiles(id),
  approved_by   uuid references public.profiles(id),
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint project_dates_ordered check (end_date is null or start_date is null or end_date >= start_date)
);
create index projects_scheme_idx on public.projects (scheme_id);

-- States a project runs in, with the target for each.
create table public.project_states (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  state_id    uuid not null references public.states(id),
  target      integer check (target is null or target >= 0),
  created_at  timestamptz not null default now(),
  unique (project_id, state_id)
);

-- A TP is created by Head - Govt Projects and mapped to a project by the AVP / Zone Commander.
create table public.project_tps (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  tp_id       uuid not null references public.training_partners(id),
  mapped_by   uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  unique (project_id, tp_id)
);

create or replace function app.can_access_project(p_project uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_global_scope()
      or app.has_scope('project', p_project)
      or exists (select 1 from public.projects pr where pr.id = p_project and pr.created_by = auth.uid())
      or exists (
           select 1 from public.project_states ps
           where ps.project_id = p_project and app.in_state_scope(ps.state_id)
         )
      or exists (
           select 1 from public.project_tps pt
           where pt.project_id = p_project
             and (app.has_scope('tp', pt.tp_id)
                  or exists (select 1 from public.training_centres tc
                             where tc.tp_id = pt.tp_id and app.has_scope('tc', tc.id)))
         );
$$;

-- Maker-checker: only Head - Govt Projects can approve, and never a project they created.
create or replace function app.projects_approval_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'active' and old.status is distinct from 'active' then
    if not app.is_admin() then
      raise exception 'Only Head - Govt Projects can approve a project';
    end if;
    if new.created_by = auth.uid() then
      raise exception 'A project cannot be approved by the person who created it';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  end if;
  return new;
end;
$$;

create trigger projects_approval before update on public.projects
  for each row execute function app.projects_approval_guard();

-- ----------------------------------------------------------------- RLS
alter table public.training_partners enable row level security;
alter table public.training_centres  enable row level security;
alter table public.projects          enable row level security;
alter table public.project_states    enable row level security;
alter table public.project_tps       enable row level security;

-- training partners (the ICA entities): created and edited by Head - Govt Projects only; AVPs, Accounts, Management and Audit read them
create policy tp_read on public.training_partners
  for select to authenticated using (app.can_access_tp(id) or app.has_any_role(array['ZONE_COMMANDER','ACCOUNTS','MANAGEMENT','AUDIT']));
create policy tp_admin_write on public.training_partners
  for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- training centres: created and edited by the AVP of the zone the state belongs to; Head - Govt Projects can see them all
create policy tc_read on public.training_centres
  for select to authenticated using (app.can_access_tc(id));
create policy tc_avp_insert on public.training_centres
  for insert to authenticated
  with check (app.has_role('ZONE_COMMANDER') and app.in_state_scope(state_id));
create policy tc_avp_update on public.training_centres
  for update to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.in_state_scope(state_id))
  with check (app.has_role('ZONE_COMMANDER') and app.in_state_scope(state_id));

-- projects: AVP / Zone Commander creates (draft or pending approval), Head - Govt Projects approves
create policy projects_read on public.projects
  for select to authenticated using (app.can_access_project(id));
create policy projects_admin_write on public.projects
  for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy projects_zone_insert on public.projects
  for insert to authenticated
  with check (app.has_role('ZONE_COMMANDER') and created_by = auth.uid()
              and status in ('draft','pending_approval'));
create policy projects_zone_update on public.projects
  for update to authenticated
  using (app.has_role('ZONE_COMMANDER') and created_by = auth.uid()
         and status in ('draft','pending_approval'))
  with check (app.has_role('ZONE_COMMANDER') and created_by = auth.uid()
              and status in ('draft','pending_approval'));

create policy project_states_read on public.project_states
  for select to authenticated using (app.can_access_project(project_id));
create policy project_states_admin_write on public.project_states
  for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy project_states_zone_write on public.project_states
  for all to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id))
  with check (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id)
              and app.in_state_scope(state_id));

create policy project_tps_read on public.project_tps
  for select to authenticated using (app.can_access_project(project_id));
create policy project_tps_admin_write on public.project_tps
  for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy project_tps_zone_write on public.project_tps
  for all to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id))
  with check (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id));

create trigger tp_touch       before update on public.training_partners for each row execute function app.touch_updated_at();
create trigger tc_touch       before update on public.training_centres  for each row execute function app.touch_updated_at();
create trigger projects_touch before update on public.projects          for each row execute function app.touch_updated_at();
