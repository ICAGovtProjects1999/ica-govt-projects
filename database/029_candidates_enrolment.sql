-- 029: candidates (manual entry and Excel upload), their documents, enrolment in a batch, and the batch stages
-- enrolment -> submitted -> live (edits stop when the batch starts). Also the daily batch timing.
-- The number of candidates of a batch follows the enrolment: when the batch is submitted, its candidate count and residential count
-- are set to what was enrolled and ticked (the number given at creation is only the plan). An Aadhaar number can be used only once.
-- Run once on top of 025-028 (needs the Supabase storage schema).

-- ---------------------------------------------------------------- batch: timing and stage
alter table public.batches
  add column if not exists start_time   time,
  add column if not exists end_time     time,
  add column if not exists batch_stage  text not null default 'enrolment' check (batch_stage in ('enrolment','submitted','live')),
  add column if not exists submitted_at timestamptz,
  add column if not exists submitted_by uuid references public.profiles(id),
  add column if not exists approved_at  timestamptz,
  add column if not exists approved_by  uuid references public.profiles(id),
  add column if not exists return_note  text;
alter table public.batches drop constraint if exists batches_time_chk;
alter table public.batches add constraint batches_time_chk check (start_time is null or end_time is null or end_time > start_time);

-- ---------------------------------------------------------------- who may do what with candidates
create or replace function app.can_manage_candidates(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(p_tc);
$$;
create or replace function app.can_view_candidates(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS','TC_PLACEMENT','TC_TRAINER','TP_MIS','TP_PLACEMENT','ZONE_COMMANDER','HO_ADMIN','AUDIT']) and app.can_access_tc(p_tc);
$$;

-- ================================================================ candidates
create sequence if not exists public.candidate_code_seq;
create table public.candidates (
  id                    uuid primary key default gen_random_uuid(),
  code                  text unique,
  tc_id                 uuid not null references public.training_centres(id),
  full_name             text not null check (length(trim(full_name)) > 0),
  father_name           text,
  gender                text not null check (gender in ('Male','Female','Other')),
  dob                   date not null,
  caste_category        text not null check (caste_category in ('General','OBC','SC','ST','Other')),
  minority              boolean not null default false,
  pwd                   boolean not null default false,
  religion              text,
  highest_qualification text not null check (length(trim(highest_qualification)) > 0),
  aadhaar_no            text not null unique check (aadhaar_no ~ '^[0-9]{12}$'),
  state                 text not null,
  district              text not null,
  address               text not null check (length(trim(address)) > 0),
  mobile                text not null check (mobile ~ '^[0-9]{10}$'),
  email                 text check (email is null or email ~ '^\S+@\S+\.\S+$'),
  residential_opted     boolean not null default false,
  source                text not null default 'manual' check (source in ('manual','excel')),
  created_by            uuid default auth.uid() references public.profiles(id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index candidates_tc_idx on public.candidates (tc_id);
alter table public.candidates enable row level security;

create table public.candidate_documents (
  id            uuid primary key default gen_random_uuid(),
  candidate_id  uuid not null references public.candidates(id) on delete cascade,
  doc_type      text not null check (doc_type in ('photo','aadhaar','qualification','experience','other')),
  doc_name      text,
  file_name     text not null,
  storage_path  text not null,
  uploaded_by   uuid default auth.uid() references public.profiles(id),
  uploaded_at   timestamptz not null default now()
);
create unique index candidate_docs_single_uq on public.candidate_documents (candidate_id, doc_type) where doc_type in ('photo','aadhaar','qualification');
create index candidate_docs_cand_idx on public.candidate_documents (candidate_id);
alter table public.candidate_documents enable row level security;

-- photo, Aadhaar card and highest qualification marksheet are mandatory; experience and other documents are optional
create or replace function app.candidate_missing(p_candidate uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare v text[] := '{}'; d text;
begin
  foreach d in array array['photo','aadhaar','qualification'] loop
    if not exists (select 1 from public.candidate_documents where candidate_id = p_candidate and doc_type = d) then
      v := array_append(v, case d when 'photo' then 'photo' when 'aadhaar' then 'Aadhaar card' else 'highest qualification marksheet' end);
    end if;
  end loop;
  return v;
end;
$$;

-- a candidate on a batch that has started can no longer be edited
create or replace function app.candidate_locked(p_candidate uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from public.batch_candidates bc join public.batches b on b.id = bc.batch_id
                 where bc.candidate_id = p_candidate and b.batch_stage = 'live' and b.start_date <= current_date);
end;
$$;

create or replace function app.candidates_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'CND-' || lpad(nextval('public.candidate_code_seq')::text, 6, '0');
  else
    if new.tc_id <> old.tc_id then raise exception 'The centre of a candidate cannot be changed'; end if;
    if app.candidate_locked(old.id) then raise exception 'This candidate is on a batch that has started. The details can no longer be changed'; end if;
    new.code := old.code;
  end if;
  new.full_name := trim(new.full_name); new.address := trim(new.address);
  new.updated_at := now();
  return new;
end;
$$;
create trigger candidates_guard_trg before insert or update on public.candidates for each row execute function app.candidates_guard();
create trigger audit_candidates after insert or update or delete on public.candidates for each row execute function app.audit_row();
create trigger audit_candidate_documents after insert or update or delete on public.candidate_documents for each row execute function app.audit_row();

create policy candidates_read on public.candidates for select to authenticated using (app.can_view_candidates(tc_id));
create policy candidates_insert on public.candidates for insert to authenticated with check (app.can_manage_candidates(tc_id));
create policy candidates_update on public.candidates for update to authenticated using (app.can_manage_candidates(tc_id)) with check (app.can_manage_candidates(tc_id));
create policy candidates_delete on public.candidates for delete to authenticated using (app.can_manage_candidates(tc_id));

create or replace function app.candidate_tc(p_candidate uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select tc_id from public.candidates where id = p_candidate;
$$;
create policy candidate_docs_read on public.candidate_documents for select to authenticated using (app.can_view_candidates(app.candidate_tc(candidate_id)));
create policy candidate_docs_write on public.candidate_documents for all to authenticated
  using (app.can_manage_candidates(app.candidate_tc(candidate_id))) with check (app.can_manage_candidates(app.candidate_tc(candidate_id)));

-- ================================================================ enrolment in a batch
create table public.batch_candidates (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batches(id) on delete cascade,
  candidate_id  uuid not null references public.candidates(id),
  residential   boolean not null default false,
  enrolled_by   uuid default auth.uid() references public.profiles(id),
  enrolled_at   timestamptz not null default now(),
  unique (batch_id, candidate_id)
);
create index batch_candidates_cand_idx on public.batch_candidates (candidate_id);
alter table public.batch_candidates enable row level security;

create or replace function app.batch_candidates_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches; c public.candidates; p public.projects; tc public.training_centres; other text; miss text[];
begin
  if tg_op = 'DELETE' then
    select * into b from public.batches where id = old.batch_id;
    if b.id is not null and b.batch_stage <> 'enrolment' then raise exception 'The batch is submitted. Reopen it before changing its candidates'; end if;
    return old;
  end if;
  select * into b from public.batches where id = new.batch_id;
  if b.batch_stage <> 'enrolment' then raise exception 'The batch is submitted. Reopen it before changing its candidates'; end if;
  select * into p from public.projects where id = b.project_id;
  select * into tc from public.training_centres where id = b.tc_id;
  if tg_op = 'UPDATE' then
    if (new.batch_id, new.candidate_id) is distinct from (old.batch_id, old.candidate_id) then raise exception 'A candidate cannot be moved. Remove and enrol again'; end if;
  else
    select * into c from public.candidates where id = new.candidate_id;
    if c.tc_id <> b.tc_id then raise exception 'The candidate belongs to another centre'; end if;
    miss := app.candidate_missing(new.candidate_id);
    if array_length(miss, 1) > 0 then raise exception 'Upload the mandatory documents of % first (missing: %)', c.full_name, array_to_string(miss, ', '); end if;
    select b2.code into other from public.batch_candidates bc2 join public.batches b2 on b2.id = bc2.batch_id
      where bc2.candidate_id = new.candidate_id and b2.id <> new.batch_id and b2.end_date >= current_date limit 1;
    if other is not null then raise exception '% is already enrolled in batch % which is not yet finished', c.full_name, other; end if;
  end if;
  if p.stay_type = 'residential' then new.residential := true;
  elsif p.stay_type = 'non_residential' or not tc.offers_residential then new.residential := false;
  end if;
  return new;
end;
$$;
create trigger batch_candidates_guard_trg before insert or update or delete on public.batch_candidates for each row execute function app.batch_candidates_guard();
create trigger audit_batch_candidates after insert or update or delete on public.batch_candidates for each row execute function app.audit_row();

create policy batch_cand_read on public.batch_candidates for select to authenticated
  using (exists (select 1 from public.batches b where b.id = batch_id and app.can_view_candidates(b.tc_id)));
create policy batch_cand_write on public.batch_candidates for all to authenticated
  using (exists (select 1 from public.batches b where b.id = batch_id and app.can_manage_candidates(b.tc_id)))
  with check (exists (select 1 from public.batches b where b.id = batch_id and app.can_manage_candidates(b.tc_id)));

-- ================================================================ batch stages
create or replace function app.batches_stage_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare sys boolean := coalesce(current_setting('app.batch_stage', true), '') = '1';
begin
  if tg_op = 'INSERT' then
    new.batch_stage := 'enrolment'; new.submitted_at := null; new.submitted_by := null; new.approved_at := null; new.approved_by := null; new.return_note := null;
    return new;
  end if;
  if not sys then
    if (new.batch_stage, new.submitted_at, new.submitted_by, new.approved_at, new.approved_by, new.return_note)
       is distinct from (old.batch_stage, old.submitted_at, old.submitted_by, old.approved_at, old.approved_by, old.return_note) then
      raise exception 'Use the Submit, Approve, Return and Reopen buttons to change the stage of a batch';
    end if;
    if old.batch_stage = 'live' and old.start_date <= current_date
       and (new.candidates, new.residential_candidates, new.start_date, new.end_date, new.start_time, new.end_time)
           is distinct from (old.candidates, old.residential_candidates, old.start_date, old.end_date, old.start_time, old.end_time) then
      raise exception 'The batch has started. Its candidates, dates and timing can no longer be changed';
    end if;
    if old.batch_stage <> 'enrolment' and (new.candidates, new.residential_candidates) is distinct from (old.candidates, old.residential_candidates) then
      raise exception 'Reopen the batch before changing the number of candidates';
    end if;
  end if;
  return new;
end;
$$;
create trigger batches_stage_guard_trg before insert or update on public.batches for each row execute function app.batches_stage_guard();

create or replace function app.batch_actor_ok(p_tc uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(p_roles) and app.can_access_tc(p_tc);
$$;

-- Admin / Centre Manager submits the batch once all its candidates are enrolled.
create or replace function public.submit_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches; n integer; r integer;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) then raise exception 'Only the centre team or the AVP can submit a batch'; end if;
  if b.batch_stage <> 'enrolment' then raise exception 'This batch is already submitted'; end if;
  if b.trainer_id is null then raise exception 'Put a trainer on the batch first'; end if;
  if b.start_time is null or b.end_time is null then raise exception 'Enter the batch start and end time first'; end if;
  select count(*), count(*) filter (where residential) into n, r from public.batch_candidates where batch_id = p_batch;
  if n = 0 then raise exception 'Enrol at least one candidate first'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set candidates = n, residential_candidates = r, batch_stage = 'submitted', submitted_at = now(), submitted_by = auth.uid(), return_note = null where id = p_batch;
  perform set_config('app.batch_stage', '', true);
  perform app.notify_role('TC_CM', b.tc_id, 'action', 'Batch ' || b.code || ' is submitted with ' || n || ' candidates and is waiting for your approval.');
end;
$$;

create or replace function public.approve_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_CM','ZONE_COMMANDER']) then raise exception 'Only the Centre Manager can approve a batch'; end if;
  if b.batch_stage <> 'submitted' then raise exception 'The batch is not waiting for approval'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set batch_stage = 'live', approved_at = now(), approved_by = auth.uid() where id = p_batch;
  perform set_config('app.batch_stage', '', true);
  perform app.notify_role('TC_ADMIN_MIS', b.tc_id, 'info', 'Batch ' || b.code || ' is approved and live.');
end;
$$;

create or replace function public.return_batch(p_batch uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_CM','ZONE_COMMANDER']) then raise exception 'Only the Centre Manager can return a batch'; end if;
  if b.batch_stage <> 'submitted' then raise exception 'The batch is not waiting for approval'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Give the reason for returning'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set batch_stage = 'enrolment', return_note = trim(p_note) where id = p_batch;
  perform set_config('app.batch_stage', '', true);
  perform app.notify_role('TC_ADMIN_MIS', b.tc_id, 'action', 'Batch ' || b.code || ' was returned: ' || trim(p_note));
end;
$$;

-- Until the batch starts it can be opened again for editing (it must then be submitted and approved again).
create or replace function public.reopen_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) then raise exception 'Only the centre team or the AVP can reopen a batch'; end if;
  if b.batch_stage = 'enrolment' then raise exception 'The batch is already open for editing'; end if;
  if b.batch_stage = 'live' and b.start_date <= current_date then raise exception 'The batch has started and can no longer be edited'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set batch_stage = 'enrolment', submitted_at = null, submitted_by = null, approved_at = null, approved_by = null where id = p_batch;
  perform set_config('app.batch_stage', '', true);
end;
$$;
grant execute on function public.submit_batch(uuid), public.approve_batch(uuid), public.return_batch(uuid, text), public.reopen_batch(uuid) to authenticated;

-- ================================================================ file store for candidate documents
insert into storage.buckets (id, name, public) values ('candidate-docs', 'candidate-docs', false) on conflict (id) do nothing;
create policy candidate_docs_read_f on storage.objects for select to authenticated
  using (bucket_id = 'candidate-docs' and app.can_view_candidates(app.tc_id_from_path(name)));
create policy candidate_docs_insert_f on storage.objects for insert to authenticated
  with check (bucket_id = 'candidate-docs' and app.can_manage_candidates(app.tc_id_from_path(name)));
create policy candidate_docs_delete_f on storage.objects for delete to authenticated
  using (bucket_id = 'candidate-docs' and app.can_manage_candidates(app.tc_id_from_path(name)));
