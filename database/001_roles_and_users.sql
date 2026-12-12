-- 001_roles_and_users.sql
-- Why: the system is multi-user with 14 roles. Roles, user profiles and the
-- scope each user's role applies to (global / zone / state / tp / tc / project)
-- must exist before any data table, because every row-level security policy
-- asks "who is this user and what is their scope?".
-- Design doc: section 2 (Users, roles and access).

create schema if not exists app;

-- ---------------------------------------------------------------- roles
create table public.roles (
  code        text primary key,
  name        text not null,
  scope_type  text not null check (scope_type in ('global','zone','state','tp','tc','project')),
  description text
);
alter table public.roles enable row level security;

create policy roles_read on public.roles
  for select to authenticated using (true);

-- ------------------------------------------------------------- profiles
-- One row per sign-in user. id is the Supabase Auth user id.
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  email       text,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- A profile row is created automatically when someone is added in Supabase Auth.
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.email))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- --------------------------------------------------------- user_scopes
-- A user can hold several (role, scope) pairs, e.g. a State coordinator for two states.
create table public.user_scopes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role_code   text not null references public.roles(code),
  scope_type  text not null check (scope_type in ('global','zone','state','tp','tc','project')),
  scope_id    uuid,
  created_at  timestamptz not null default now(),
  -- global scope carries no id; every other scope must carry one
  constraint scope_id_matches_type check ((scope_type = 'global') = (scope_id is null)),
  constraint user_scopes_unique unique nulls not distinct (user_id, role_code, scope_type, scope_id)
);
alter table public.user_scopes enable row level security;
create index user_scopes_user_idx on public.user_scopes (user_id);

-- The scope type of an assignment must be the one the role is defined for.
create or replace function app.check_scope_matches_role()
returns trigger
language plpgsql
as $$
declare
  expected text;
begin
  select scope_type into expected from public.roles where code = new.role_code;
  if expected is distinct from new.scope_type then
    raise exception 'Role % needs scope type %, got %', new.role_code, expected, new.scope_type;
  end if;
  return new;
end;
$$;

create trigger user_scopes_check_scope
  before insert or update on public.user_scopes
  for each row execute function app.check_scope_matches_role();

-- ------------------------------------------------------ helper functions
-- security definer so policies can read user_scopes without recursing into its own RLS.
create or replace function app.has_role(p_role text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_scopes us
    join public.profiles p on p.id = us.user_id
    where us.user_id = auth.uid() and us.role_code = p_role and p.is_active
  );
$$;

create or replace function app.has_any_role(p_roles text[])
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_scopes us
    join public.profiles p on p.id = us.user_id
    where us.user_id = auth.uid() and us.role_code = any (p_roles) and p.is_active
  );
$$;

create or replace function app.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$ select app.has_role('HO_ADMIN'); $$;

-- ---------------------------------------------------------------- policies
create policy profiles_read_own_or_admin on public.profiles
  for select to authenticated
  using (id = auth.uid() or app.is_admin());

create policy profiles_admin_write on public.profiles
  for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy user_scopes_read_own_or_admin on public.user_scopes
  for select to authenticated
  using (user_id = auth.uid() or app.is_admin());

create policy user_scopes_admin_write on public.user_scopes
  for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy roles_admin_write on public.roles
  for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- Shared timestamp helper used by later migrations.
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();
