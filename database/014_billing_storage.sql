-- 014_billing_storage.sql
-- Why: the invoice raised by Accounts is a file that the AVP / State coordinator downloads and submits to the
-- department. Files live in the private bucket "billing-docs" under <invoice id>/<file name>. Needs Supabase (storage schema).

insert into storage.buckets (id, name, public) values ('billing-docs', 'billing-docs', false) on conflict (id) do nothing;

create or replace function app.invoice_id_from_path(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- Read: whoever can see the invoice row (the invoice table's own policy decides).
create policy billing_docs_read on storage.objects
  for select to authenticated
  using (bucket_id = 'billing-docs' and exists (select 1 from public.batch_invoices bi where bi.id = app.invoice_id_from_path(name)));
-- Upload: Accounts only.
create policy billing_docs_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'billing-docs' and app.has_role('ACCOUNTS')
              and exists (select 1 from public.batch_invoices bi where bi.id = app.invoice_id_from_path(name)));
