-- 011_project_storage.sql
-- Why: the work order, agreement and approval documents of a project need a private file store,
-- separate from the tender files. Files live in the private bucket "project-docs" under
-- <project id>/<file name>; access follows the same rule as the project record.
-- Needs Supabase (the storage schema).

insert into storage.buckets (id, name, public)
values ('project-docs', 'project-docs', false)
on conflict (id) do nothing;

create or replace function app.project_id_from_path(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

create policy project_docs_read on storage.objects
  for select to authenticated
  using (bucket_id = 'project-docs' and app.can_access_project(app.project_id_from_path(name)));

create policy project_docs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'project-docs'
    and app.can_access_project(app.project_id_from_path(name))
    and app.has_any_role(array['ZONE_COMMANDER','ACCOUNTS'])
  );
