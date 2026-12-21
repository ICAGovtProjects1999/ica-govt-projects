-- 004_audit_log.sql
-- Why: the design requires a full audit trail (who, when, old value, new value)
-- for every change, with nothing hard-deleted without a trace. A generic trigger
-- writes one audit_log row per insert, update and delete. Only Head - Govt Projects and the
-- Audit team can read the log; nobody can edit or remove entries.
-- Design doc: section 1 (design principles) and section 5 (audit_log).

create table public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   text,
  action      text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create index audit_log_table_record_idx on public.audit_log (table_name, record_id);
create index audit_log_changed_at_idx   on public.audit_log (changed_at);

create policy audit_log_read on public.audit_log
  for select to authenticated
  using (app.has_any_role(array['HO_ADMIN','AUDIT']));
-- No insert/update/delete policy: only the trigger below (security definer) writes.

create or replace function app.audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (table_name, record_id, action, new_data, changed_by)
    values (tg_table_name, coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'code'), 'INSERT', to_jsonb(new), auth.uid());
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (table_name, record_id, action, old_data, new_data, changed_by)
    values (tg_table_name, coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'code'), 'UPDATE', to_jsonb(old), to_jsonb(new), auth.uid());
    return new;
  else
    insert into public.audit_log (table_name, record_id, action, old_data, changed_by)
    values (tg_table_name, coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'code'), 'DELETE', to_jsonb(old), auth.uid());
    return old;
  end if;
end;
$$;

-- Log entries cannot be changed or removed, even by the table owner through the API.
create or replace function app.audit_log_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_log is append-only';
end;
$$;

create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function app.audit_log_immutable();

-- Attach the audit trigger to every table created so far.
-- Later migrations that add tables must add their own trigger line.
create trigger audit_roles              after insert or update or delete on public.roles              for each row execute function app.audit_row();
create trigger audit_profiles           after insert or update or delete on public.profiles           for each row execute function app.audit_row();
create trigger audit_user_scopes        after insert or update or delete on public.user_scopes        for each row execute function app.audit_row();
create trigger audit_zones              after insert or update or delete on public.zones              for each row execute function app.audit_row();
create trigger audit_states             after insert or update or delete on public.states             for each row execute function app.audit_row();
create trigger audit_districts          after insert or update or delete on public.districts          for each row execute function app.audit_row();
create trigger audit_trades             after insert or update or delete on public.trades             for each row execute function app.audit_row();
create trigger audit_schemes            after insert or update or delete on public.schemes            for each row execute function app.audit_row();
create trigger audit_training_partners  after insert or update or delete on public.training_partners  for each row execute function app.audit_row();
create trigger audit_training_centres   after insert or update or delete on public.training_centres   for each row execute function app.audit_row();
create trigger audit_projects           after insert or update or delete on public.projects           for each row execute function app.audit_row();
create trigger audit_project_states     after insert or update or delete on public.project_states     for each row execute function app.audit_row();
create trigger audit_project_tps        after insert or update or delete on public.project_tps        for each row execute function app.audit_row();
