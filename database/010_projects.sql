-- 010_projects.sql
-- Why: Phase 2 stage 4 and 5. The AVP creates a project (from a won tender, or directly for a
-- work order), fills in targets per state, billing milestones and the mapped training partners,
-- and submits it for approval. HO Admin approves or returns it (never the creator). A project
-- cannot be submitted until it is complete, so nothing half-filled reaches approval.
-- Design doc: section 3 (stages 4 to 6, billing milestones) and section 5 (project record).

alter table public.projects
  add column if not exists tender_id      uuid unique references public.tenders(id),
  add column if not exists department     text,
  add column if not exists project_value  numeric(16,2) check (project_value is null or project_value >= 0),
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

-- ------------------------------------------------------- billing milestones
-- Each milestone later drives the invoice and receipt flags (invoice within 7 / 15 days,
-- payment within 30 / 90 days) in the Billing module.
create table public.project_milestones (
  id                    uuid primary key default gen_random_uuid(),
  project_id            uuid not null references public.projects(id) on delete cascade,
  seq                   integer not null default 1,
  name                  text not null,
  percent               numeric(5,2) not null check (percent > 0 and percent <= 100),
  expected_invoice_date date,
  created_at            timestamptz not null default now()
);
create index project_milestones_project_idx on public.project_milestones (project_id);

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

alter table public.project_milestones enable row level security;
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
begin
  select * into p from public.projects where id = p_project;
  if p.work_order_no is null or p.work_order_date is null then v := array_append(v, 'work order number and date'); end if;
  if p.start_date is null or p.end_date is null then v := array_append(v, 'start and end dates'); end if;
  if not exists (select 1 from public.project_states where project_id = p_project and coalesce(target, 0) > 0) then
    v := array_append(v, 'at least one state with a target');
  end if;
  select coalesce(sum(percent), 0) into v_pct from public.project_milestones where project_id = p_project;
  if v_pct <> 100 then v := array_append(v, ('billing milestones adding up to 100 percent (now ' || v_pct || ')')); end if;
  if not exists (select 1 from public.project_tps where project_id = p_project) then v := array_append(v, 'at least one mapped training partner'); end if;
  return v;
end;
$$;

-- --------------------------------------------------------- status rules
-- Maker-checker and workflow:
--  draft -> pending_approval : the AVP who created it, once complete (project_missing is empty)
--  pending_approval -> active : HO Admin only, never the creator
--  pending_approval -> draft  : HO Admin returns it with a note
--  active -> closed           : HO Admin
-- HO Admin changes only the status and approval columns, never the project details.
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
  if v_admin and not v_avp and (to_jsonb(new) - v_cols) is distinct from (to_jsonb(old) - v_cols) then
    raise exception 'HO Admin approves or returns a project but does not edit its details';
  end if;
  if old.status in ('pending_approval','active','closed') and not v_admin
     and (to_jsonb(new) - v_cols) is distinct from (to_jsonb(old) - v_cols) then
    raise exception 'A submitted project cannot be edited until it is returned';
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
      if not v_admin then raise exception 'Only HO Admin can approve a project'; end if;
      if new.created_by = auth.uid() then raise exception 'A project cannot be approved by the person who created it'; end if;
      new.approved_by := auth.uid();
      new.approved_at := now();
    elsif old.status = 'pending_approval' and new.status = 'draft' then
      if not v_admin then raise exception 'Only HO Admin can return a project'; end if;
      if coalesce(new.approval_note, '') = '' then raise exception 'Give a reason when returning a project'; end if;
    elsif old.status = 'active' and new.status = 'closed' then
      if not v_admin then raise exception 'Only HO Admin can close a project'; end if;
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
create policy projects_zone_update on public.projects
  for update to authenticated
  using (app.has_role('ZONE_COMMANDER') and created_by = auth.uid() and status = 'draft')
  with check (app.has_role('ZONE_COMMANDER') and created_by = auth.uid() and status in ('draft','pending_approval'));

-- States, milestones: editable by the creating AVP only while the project is a draft.
drop policy if exists project_states_admin_write on public.project_states;
drop policy if exists project_states_zone_write on public.project_states;
create or replace function app.project_is_editable(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.projects where id = p_project and created_by = auth.uid() and status = 'draft');
$$;
create policy project_states_zone_write on public.project_states
  for all to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.project_is_editable(project_id))
  with check (app.has_role('ZONE_COMMANDER') and app.project_is_editable(project_id)
              and app.in_state_scope(state_id));

create policy project_milestones_read on public.project_milestones
  for select to authenticated using (app.can_access_project(project_id));
create policy project_milestones_zone_write on public.project_milestones
  for all to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.project_is_editable(project_id))
  with check (app.has_role('ZONE_COMMANDER') and app.project_is_editable(project_id));

-- Training partners: mapped by the AVP while the project is a draft or active.
drop policy if exists project_tps_admin_write on public.project_tps;
drop policy if exists project_tps_zone_write on public.project_tps;
create policy project_tps_zone_write on public.project_tps
  for all to authenticated
  using (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id)
         and exists (select 1 from public.projects p where p.id = project_id and p.status in ('draft','active')))
  with check (app.has_role('ZONE_COMMANDER') and app.can_access_project(project_id)
         and exists (select 1 from public.projects p where p.id = project_id and p.status in ('draft','active')));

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
create trigger audit_project_milestones after insert or update or delete on public.project_milestones for each row execute function app.audit_row();
create trigger audit_project_documents  after insert or update or delete on public.project_documents  for each row execute function app.audit_row();
