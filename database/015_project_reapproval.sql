-- Why: once a project is approved, the AVP may still change it, but every change set must be approved again by Head - Govt Projects.
-- While the change is being prepared (status 'revising') and while it waits (status 'pending_approval' with
-- resume_status set) the project is on hold: only the AVP edits it while revising, nobody edits it while waiting.
-- Batches, attendance and training are NOT affected by the hold (a project that resumes as active still accepts batches).
alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check
  check (status in ('draft','revising','pending_approval','active','closed'));
alter table public.projects add column if not exists resume_status text check (resume_status in ('active','closed'));

create or replace function app.projects_approval_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := app.is_admin();
  v_avp   boolean := app.has_role('ZONE_COMMANDER');
  v_cols  text[] := array['status','approved_by','approved_at','approval_note','submitted_at','updated_at','resume_status'];
  v_missing text[];
  v_return text := case when old.resume_status is null then 'draft' else 'revising' end;
begin
  if (to_jsonb(new) - v_cols) is distinct from (to_jsonb(old) - v_cols) then
    if old.status = 'pending_approval' then
      raise exception 'The project is on hold, waiting for approval. It can be edited again once it is returned or approved';
    end if;
    if old.status in ('active','closed') then
      raise exception 'Choose Edit project first. Changes to an approved project go to Head - Govt Projects for approval and the project is on hold until then';
    end if;
    if v_admin and not v_avp and old.status in ('draft','revising') then
      raise exception 'Head - Govt Projects does not edit a project that is being prepared';
    end if;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'draft' and new.status = 'pending_approval' then
      if new.created_by <> auth.uid() then raise exception 'Only the AVP who created the project can submit it'; end if;
      v_missing := app.project_missing(new.id);
      if array_length(v_missing, 1) > 0 then raise exception 'Project is not complete. Missing: %', array_to_string(v_missing, '; '); end if;
      new.submitted_at := now(); new.approval_note := null;
    elsif old.status in ('active','closed') and new.status = 'revising' then
      if not v_avp then raise exception 'Only an AVP can start changes to an approved project'; end if;
      new.resume_status := old.status; new.approval_note := null;
    elsif old.status = 'revising' and new.status = 'pending_approval' then
      if not v_avp then raise exception 'Only an AVP can submit changes'; end if;
      v_missing := app.project_missing(new.id);
      if array_length(v_missing, 1) > 0 then raise exception 'Project is not complete. Missing: %', array_to_string(v_missing, '; '); end if;
      new.submitted_at := now(); new.approval_note := null;
    elsif old.status = 'pending_approval' and new.status = coalesce(old.resume_status, 'active') then
      if not v_admin then raise exception 'Only Head - Govt Projects can approve a project'; end if;
      if old.resume_status is null and new.created_by = auth.uid() then raise exception 'A project cannot be approved by the person who created it'; end if;
      new.approved_by := auth.uid(); new.approved_at := now(); new.resume_status := null;
    elsif old.status = 'pending_approval' and new.status = v_return then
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

-- Parts of a project are edited only by an AVP, only while the project is a draft (creator) or being revised.
create or replace function app.project_can_edit(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project and app.has_role('ZONE_COMMANDER')
      and ((p.status = 'draft' and p.created_by = auth.uid())
        or (p.status = 'revising' and app.can_access_project(p.id)))
  );
$$;

drop policy if exists projects_zone_update on public.projects;
create policy projects_zone_update on public.projects
  for update to authenticated
  using (app.has_role('ZONE_COMMANDER')
         and ((created_by = auth.uid() and status in ('draft','revising','active','closed'))
              or (status in ('revising','active','closed') and app.can_access_project(id))))
  with check (app.has_role('ZONE_COMMANDER') and status in ('draft','revising','pending_approval','active','closed'));

-- The hold does not stop batches: batches_guard (012) accepts a project that resumes as active.
create or replace function app.projects_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text := new.code || ' - ' || new.name;
begin
  if new.status is distinct from old.status then
    if new.status = 'pending_approval' then
      perform app.notify_roles_project(array['HO_ADMIN'], new.id, 'approval_needed',
        case when new.resume_status is null then 'Project ' || v_label || ' is waiting for your approval.'
             else 'Changes to project ' || v_label || ' need your approval. The project is on hold until then; training continues.' end);
    elsif new.status in ('active','closed') and old.status = 'pending_approval' then
      perform app.notify_user_project(new.created_by, new.id, 'info', 'Project approved: ' || v_label || '.');
      perform app.notify_roles_project(array['ACCOUNTS','BD'], new.id, 'info', 'Project approved: ' || v_label || '. Billing milestones are now set.');
    elsif new.status in ('draft','revising') and old.status = 'pending_approval' then
      perform app.notify_user_project(new.created_by, new.id, 'action', 'Project returned: ' || v_label || '. Reason: ' || coalesce(new.approval_note, '-'));
    elsif new.status = 'revising' then
      perform app.notify_roles_project(array['HO_ADMIN'], new.id, 'info', 'Project ' || v_label || ' is on hold while the AVP prepares changes.');
    elsif new.status = 'closed' then
      perform app.notify_roles_project(array['ACCOUNTS'], new.id, 'info', 'Project closed: ' || v_label || '.');
    end if;
  end if;
  return new;
end;
$$;
