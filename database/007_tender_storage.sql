-- 007_tender_storage.sql
-- Why: tender notices, corrigenda, bid documents and the fee / EMD / PBG proofs need a private
-- file store. Files live in the private bucket "tender-docs" under <tender id>/<file name>, and
-- the same rule that decides who sees a tender decides who can read or add its files.
-- Needs Supabase (the storage schema). Nobody can overwrite or delete a file from the app.

insert into storage.buckets (id, name, public)
values ('tender-docs', 'tender-docs', false)
on conflict (id) do nothing;

create or replace function app.tender_id_from_path(p_name text)
returns uuid
language sql immutable
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

create policy tender_docs_read on storage.objects
  for select to authenticated
  using (bucket_id = 'tender-docs' and app.can_see_tender(app.tender_id_from_path(name)));

create policy tender_docs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tender-docs'
    and app.can_see_tender(app.tender_id_from_path(name))
    and app.has_any_role(array['HO_ADMIN','BD','ZONE_COMMANDER','ACCOUNTS','PAYMENT'])
  );
