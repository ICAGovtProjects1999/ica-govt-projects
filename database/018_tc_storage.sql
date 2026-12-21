-- 018_tc_storage.sql
-- Why: private file store for centre documents. Files live in the private bucket "tc-docs" under <centre id>/<file name>;
-- anyone who can see the centre can read them, only the AVP of the centre's zone can upload.
-- Needs Supabase (the storage schema).

insert into storage.buckets (id, name, public) values ('tc-docs', 'tc-docs', false) on conflict (id) do nothing;

create or replace function app.tc_id_from_path(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;
create policy tc_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'tc-docs' and app.can_access_tc(app.tc_id_from_path(name)));
create policy tc_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tc-docs' and app.has_role('ZONE_COMMANDER') and app.can_access_tc(app.tc_id_from_path(name)));
