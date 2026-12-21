-- Why: a training centre is created by the AVP against a project, with its capacity (boys / girls,
-- residential / non-residential), tools and infrastructure, and the job roles of that project it will run (editable
-- later). Batches may only be created for a centre mapped to the project and to the job role. Due diligence is dropped.
-- Apply right after 012 (the batch guard in 012 reads these tables).
alter table public.training_centres add column if not exists nsdc_tc_id text;
alter table public.training_centres add column if not exists tools text;
alter table public.training_centres add column if not exists infrastructure text;
alter table public.training_centres add column if not exists washroom_boys integer not null default 0 check (washroom_boys >= 0);
alter table public.training_centres add column if not exists washroom_girls integer not null default 0 check (washroom_girls >= 0);
alter table public.training_centres add column if not exists cap_boys_non_residential integer not null default 0 check (cap_boys_non_residential >= 0);
alter table public.training_centres add column if not exists cap_girls_non_residential integer not null default 0 check (cap_girls_non_residential >= 0);
alter table public.training_centres add column if not exists cap_boys_residential integer not null default 0 check (cap_boys_residential >= 0);
alter table public.training_centres add column if not exists cap_girls_residential integer not null default 0 check (cap_girls_residential >= 0);

-- Total capacity is always the sum of the four, residential capacity only counts when the centre offers it.
create or replace function app.tc_capacity_total()
returns trigger language plpgsql as $$
begin
  if new.washroom_boys < 1 or new.washroom_girls < 1 then
    raise exception 'Washrooms for boys and for girls are required (at least one each)';
  end if;
  if not new.offers_residential then
    new.cap_boys_residential := 0; new.cap_girls_residential := 0;
  end if;
  new.capacity := new.cap_boys_non_residential + new.cap_girls_non_residential + new.cap_boys_residential + new.cap_girls_residential;
  return new;
end;
$$;
drop trigger if exists tc_capacity_total_trg on public.training_centres;
create trigger tc_capacity_total_trg before insert or update on public.training_centres
  for each row execute function app.tc_capacity_total();

-- Which projects a centre works for, and which of each project's job roles it runs.
create table public.tc_projects (
  id         uuid primary key default gen_random_uuid(),
  tc_id      uuid not null references public.training_centres(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (tc_id, project_id)
);
create table public.tc_job_roles (
  id          uuid primary key default gen_random_uuid(),
  tc_id       uuid not null references public.training_centres(id) on delete cascade,
  job_role_id uuid not null references public.project_job_roles(id) on delete cascade,
  created_by  uuid default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  unique (tc_id, job_role_id)
);
create index tc_projects_project_idx on public.tc_projects (project_id);
create index tc_job_roles_tc_idx on public.tc_job_roles (tc_id);
alter table public.tc_projects enable row level security;
alter table public.tc_job_roles enable row level security;

-- A centre can be mapped only to a project that runs in the centre's state; its job roles must be of mapped projects.
create or replace function app.tc_projects_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_state uuid;
begin
  select state_id into v_state from public.training_centres where id = new.tc_id;
  if not exists (select 1 from public.project_states ps where ps.project_id = new.project_id and ps.state_id = v_state) then
    raise exception 'The project does not run in the state of this centre';
  end if;
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.status in ('active','revising','pending_approval') and (p.status = 'active' or p.resume_status = 'active')) then
    raise exception 'A centre can be mapped only to an approved (active) project';
  end if;
  if exists (select 1 from public.projects p join public.training_centres tc on tc.id = new.tc_id
             where p.id = new.project_id and p.tp_id is not null and tc.tp_id <> p.tp_id) then
    raise exception 'The centre belongs to a different training partner (ICA entity) than the project';
  end if;
  return new;
end;
$$;
create trigger tc_projects_guard_trg before insert on public.tc_projects for each row execute function app.tc_projects_guard();

create or replace function app.tc_job_roles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.project_job_roles j join public.tc_projects x on x.project_id = j.project_id
                 where j.id = new.job_role_id and x.tc_id = new.tc_id) then
    raise exception 'Map the centre to the project first; a job role must belong to a project the centre is mapped to';
  end if;
  return new;
end;
$$;
create trigger tc_job_roles_guard_trg before insert on public.tc_job_roles for each row execute function app.tc_job_roles_guard();

create policy tc_projects_read on public.tc_projects for select to authenticated using (app.can_access_tc(tc_id));
create policy tc_projects_write on public.tc_projects for all to authenticated
  using (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)))
  with check (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)));
create policy tc_job_roles_read on public.tc_job_roles for select to authenticated using (app.can_access_tc(tc_id));
create policy tc_job_roles_write on public.tc_job_roles for all to authenticated
  using (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)))
  with check (exists (select 1 from public.training_centres tc where tc.id = tc_id and app.has_role('ZONE_COMMANDER') and app.in_state_scope(tc.state_id)));

-- Users of a mapped centre can read the project (and, through it, its job roles and rates).
create or replace function app.can_access_project(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_global_scope()
      or app.has_scope('project', p_project)
      or exists (select 1 from public.projects pr where pr.id = p_project and pr.created_by = auth.uid())
      or exists (select 1 from public.project_states ps where ps.project_id = p_project and app.in_state_scope(ps.state_id))
      or exists (select 1 from public.tc_projects x where x.project_id = p_project and app.can_access_tc(x.tc_id))
      or exists (
           select 1 from public.projects pr
           where pr.id = p_project and pr.tp_id is not null
             and (app.has_scope('tp', pr.tp_id)
                  or exists (select 1 from public.training_centres tc where tc.tp_id = pr.tp_id and app.has_scope('tc', tc.id))));
$$;

create trigger audit_tc_projects after insert or update or delete on public.tc_projects for each row execute function app.audit_row();
create trigger audit_tc_job_roles after insert or update or delete on public.tc_job_roles for each row execute function app.audit_row();
