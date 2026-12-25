-- 025_trainers.sql
-- Why: trainer profiles. A trainer registers himself (email, password and the centre code given by his Centre Manager), fills in
-- personal, contact, address, ID, TOT, bank and qualification details, and uploads his photo and documents. He then submits the
-- profile and the Centre Manager of his centre (or the AVP of the zone) verifies it once. Verification gives the trainer the
-- TC Trainer role for his centre; after that he is not checked again. One trainer belongs to one centre.
-- Mandatory: photo, Aadhaar number + card, TR ID number (no document), TOT certificate (number + document), bank details +
-- passbook front page / cancelled cheque, 10th and 12th (details + marksheets). Other documents can be added without limit.
-- A trainer can ask to move to another centre; the Centre Manager of his CURRENT centre (or the AVP) approves it, one approval is
-- enough, and he can move only when he has no running or coming batch (the Centre Manager first puts another trainer on it).
-- A batch must have a verified trainer of its centre. When a trainer leaves, the Centre Manager puts another verified trainer on the
-- batch; every change is kept in the batch's trainer history.
-- Needs Supabase (auth + storage schemas).

create sequence if not exists public.trainer_code_seq;

create table public.trainers (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default ('ICA-TRN-' || lpad(nextval('public.trainer_code_seq')::text, 5, '0')),
  user_id       uuid unique references public.profiles(id) on delete set null,
  tc_id         uuid not null references public.training_centres(id),
  status        text not null default 'draft' check (status in ('draft','submitted','verified','returned')),
  -- personal
  full_name     text not null,
  father_name   text,
  dob           date,
  gender        text check (gender is null or gender in ('Male','Female','Other')),
  experience_years numeric(4,1) check (experience_years is null or experience_years >= 0),
  -- contact
  mobile        text check (mobile is null or mobile ~ '^[0-9]{10}$'),
  alt_mobile    text check (alt_mobile is null or alt_mobile ~ '^[0-9]{10}$'),
  email         text,
  alt_email     text,
  -- current address
  addr_line     text, addr_city text, addr_district text, addr_state text,
  addr_pincode  text check (addr_pincode is null or addr_pincode ~ '^[0-9]{6}$'),
  perm_same     boolean not null default true,
  perm_line     text, perm_city text, perm_district text, perm_state text,
  perm_pincode  text check (perm_pincode is null or perm_pincode ~ '^[0-9]{6}$'),
  -- identity and certification
  aadhaar_no    text unique check (aadhaar_no is null or aadhaar_no ~ '^[0-9]{12}$'),
  pan_no        text check (pan_no is null or pan_no ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  tr_id         text unique,
  tot_certificate_no   text,
  tot_certificate_date date,
  -- bank
  bank_holder   text, bank_name text, bank_account_no text,
  bank_ifsc     text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_branch   text,
  -- verification
  submitted_at  timestamptz,
  verified_by   uuid references public.profiles(id),
  verified_at   timestamptz,
  return_note   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index trainers_tc_idx on public.trainers (tc_id);
alter table public.trainers enable row level security;

create table public.trainer_qualifications (
  id            uuid primary key default gen_random_uuid(),
  trainer_id    uuid not null references public.trainers(id) on delete cascade,
  level         text not null check (level in ('10th','12th','iti','diploma','graduation','post_graduation','other')),
  course_name   text,
  board_university text,
  passing_year  integer check (passing_year is null or passing_year between 1950 and 2100),
  percentage    numeric(5,2) check (percentage is null or (percentage >= 0 and percentage <= 100))
);
create unique index trainer_qual_school_uq on public.trainer_qualifications (trainer_id, level) where level in ('10th','12th');
alter table public.trainer_qualifications enable row level security;

create table public.trainer_documents (
  id            uuid primary key default gen_random_uuid(),
  trainer_id    uuid not null references public.trainers(id) on delete cascade,
  doc_type      text not null check (doc_type in ('photo','aadhaar','bank_proof','tot_certificate','qual_10','qual_12','qualification','other')),
  doc_name      text,
  file_name     text not null,
  storage_path  text not null,
  uploaded_by   uuid default auth.uid() references public.profiles(id),
  uploaded_at   timestamptz not null default now()
);
create unique index trainer_docs_single_uq on public.trainer_documents (trainer_id, doc_type) where doc_type not in ('qualification','other');
alter table public.trainer_documents enable row level security;

-- ---------------------------------------------------------------- who may do what
create or replace function app.can_manage_trainer(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(p_tc);
$$;
create or replace function app.can_verify_trainer(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(p_tc);
$$;
create or replace function app.can_view_trainer_tc(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.can_manage_trainer(p_tc) or (app.has_any_role(array['HO_ADMIN','AUDIT']) and app.can_access_tc(p_tc));
$$;
create or replace function app.trainer_can_view(p_trainer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trainers t where t.id = p_trainer and (t.user_id = auth.uid() or app.can_view_trainer_tc(t.tc_id)));
$$;
-- the trainer himself while the profile is a draft or returned, or the centre's staff at any time
create or replace function app.trainer_can_edit(p_trainer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trainers t where t.id = p_trainer
    and ((t.user_id = auth.uid() and t.status in ('draft','returned')) or app.can_manage_trainer(t.tc_id)));
$$;

create policy trainers_read on public.trainers for select to authenticated
  using (user_id = auth.uid() or app.can_view_trainer_tc(tc_id));
create policy trainers_update on public.trainers for update to authenticated
  using ((user_id = auth.uid() and status in ('draft','returned','submitted')) or app.can_manage_trainer(tc_id))
  with check (user_id = auth.uid() or app.can_manage_trainer(tc_id));

create policy trainer_qual_read on public.trainer_qualifications for select to authenticated using (app.trainer_can_view(trainer_id));
create policy trainer_qual_write on public.trainer_qualifications for all to authenticated
  using (app.trainer_can_edit(trainer_id)) with check (app.trainer_can_edit(trainer_id));
create policy trainer_docs_read on public.trainer_documents for select to authenticated using (app.trainer_can_view(trainer_id));
create policy trainer_docs_write on public.trainer_documents for all to authenticated
  using (app.trainer_can_edit(trainer_id)) with check (app.trainer_can_edit(trainer_id));

-- ---------------------------------------------------------------- completeness
create or replace function app.trainer_missing(p_trainer uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare t public.trainers; v text[] := '{}'; d text;
begin
  select * into t from public.trainers where id = p_trainer;
  if t.id is null then return array['trainer not found']; end if;
  if coalesce(t.full_name,'') = '' then v := array_append(v, 'full name'::text); end if;
  if coalesce(t.father_name,'') = '' then v := array_append(v, 'father / spouse name'::text); end if;
  if t.dob is null then v := array_append(v, 'date of birth'::text); end if;
  if t.gender is null then v := array_append(v, 'gender'::text); end if;
  if t.mobile is null then v := array_append(v, 'mobile number'::text); end if;
  if coalesce(t.email,'') = '' then v := array_append(v, 'email'::text); end if;
  if coalesce(t.addr_line,'') = '' or coalesce(t.addr_city,'') = '' or coalesce(t.addr_district,'') = '' or coalesce(t.addr_state,'') = '' or t.addr_pincode is null then v := array_append(v, 'complete current address'::text); end if;
  if not t.perm_same and (coalesce(t.perm_line,'') = '' or coalesce(t.perm_city,'') = '' or coalesce(t.perm_district,'') = '' or coalesce(t.perm_state,'') = '' or t.perm_pincode is null) then v := array_append(v, 'complete permanent address'::text); end if;
  if t.aadhaar_no is null then v := array_append(v, 'Aadhaar number'::text); end if;
  if coalesce(t.tr_id,'') = '' then v := array_append(v, 'TR ID'::text); end if;
  if coalesce(t.tot_certificate_no,'') = '' then v := array_append(v, 'TOT certificate number'::text); end if;
  if coalesce(t.bank_holder,'') = '' or coalesce(t.bank_name,'') = '' or coalesce(t.bank_account_no,'') = '' or t.bank_ifsc is null then v := array_append(v, 'bank details (holder, bank, account number, IFSC)'::text); end if;
  if not exists (select 1 from public.trainer_qualifications where trainer_id = p_trainer and level = '10th') then v := array_append(v, '10th qualification details'::text); end if;
  if not exists (select 1 from public.trainer_qualifications where trainer_id = p_trainer and level = '12th') then v := array_append(v, '12th qualification details'::text); end if;
  for d in select unnest(array['photo','aadhaar','bank_proof','tot_certificate','qual_10','qual_12']) loop
    if not exists (select 1 from public.trainer_documents where trainer_id = p_trainer and doc_type = d) then
      v := array_append(v, (case d when 'photo' then 'photo' when 'aadhaar' then 'Aadhaar card' when 'bank_proof' then 'bank passbook front page or cancelled cheque'
                 when 'tot_certificate' then 'TOT certificate' when 'qual_10' then '10th marksheet / certificate' else '12th marksheet / certificate' end)::text);
    end if;
  end loop;
  return v;
end;
$$;

-- ---------------------------------------------------------------- status rules
create or replace function app.trainers_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_cols text[] := array['status','submitted_at','verified_by','verified_at','return_note','updated_at'];
  v_staff boolean := app.can_manage_trainer(old.tc_id);
  v_owner boolean := old.user_id = auth.uid();
  v_missing text[];
begin
  if new.user_id is distinct from old.user_id or new.code is distinct from old.code
     or (new.tc_id is distinct from old.tc_id and coalesce(current_setting('app.trainer_transfer', true), '') <> '1') then
    raise exception 'The centre and login of a trainer cannot be changed here';
  end if;
  if (to_jsonb(new) - v_cols) is distinct from (to_jsonb(old) - v_cols) then
    if not v_staff and not (v_owner and old.status in ('draft','returned')) then
      raise exception 'The profile cannot be edited now. Ask your Centre Manager to change it';
    end if;
  end if;
  if new.status is distinct from old.status then
    if old.status in ('draft','returned') and new.status = 'submitted' then
      if not v_owner and not v_staff then raise exception 'Not allowed to submit this profile'; end if;
      v_missing := app.trainer_missing(new.id);
      if array_length(v_missing, 1) > 0 then raise exception 'The profile is not complete. Missing: %', array_to_string(v_missing, '; '); end if;
      new.submitted_at := now(); new.return_note := null;
    elsif old.status = 'submitted' and new.status = 'verified' then
      if not app.can_verify_trainer(old.tc_id) then raise exception 'Only the Centre Manager or the AVP can verify a trainer'; end if;
      new.verified_by := auth.uid(); new.verified_at := now(); new.return_note := null;
      if new.user_id is not null then
        insert into public.user_scopes (user_id, role_code, scope_type, scope_id) values (new.user_id, 'TC_TRAINER', 'tc', new.tc_id) on conflict do nothing;
      end if;
    elsif old.status in ('submitted','verified') and new.status = 'returned' then
      if not app.can_verify_trainer(old.tc_id) then raise exception 'Only the Centre Manager or the AVP can return a profile'; end if;
      if coalesce(new.return_note,'') = '' then raise exception 'Give a reason when returning a profile'; end if;
    else
      raise exception 'Invalid status change: % to %', old.status, new.status;
    end if;
  end if;
  return new;
end;
$$;
create trigger trainers_guard_trg before update on public.trainers for each row execute function app.trainers_guard();
create trigger trainers_touch before update on public.trainers for each row execute function app.touch_updated_at();

create or replace function app.trainers_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'submitted' then
      insert into public.notifications (user_id, kind, message)
      select distinct us.user_id, 'action', 'Trainer profile ' || new.code || ' - ' || new.full_name || ' is waiting for your verification.'
      from public.user_scopes us join public.profiles p on p.id = us.user_id and p.is_active
      where us.role_code = 'TC_CM' and us.scope_type = 'tc' and us.scope_id = new.tc_id;
    elsif new.status = 'verified' and new.user_id is not null then
      insert into public.notifications (user_id, kind, message) values (new.user_id, 'info', 'Your trainer profile is verified.');
    elsif new.status = 'returned' and new.user_id is not null then
      insert into public.notifications (user_id, kind, message) values (new.user_id, 'action', 'Your trainer profile was returned. Reason: ' || coalesce(new.return_note, '-'));
    end if;
  end if;
  return new;
end;
$$;
create trigger trainers_notify_trg after update on public.trainers for each row execute function app.trainers_notify();

create trigger audit_trainers after insert or update or delete on public.trainers for each row execute function app.audit_row();
create trigger audit_trainer_qualifications after insert or update or delete on public.trainer_qualifications for each row execute function app.audit_row();
create trigger audit_trainer_documents after insert or update or delete on public.trainer_documents for each row execute function app.audit_row();

-- ---------------------------------------------------------------- self-registration
-- Before signing up, a trainer can check the centre code his Centre Manager gave him (works without signing in).
create or replace function public.centre_for_code(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select name from public.training_centres where upper(code) = upper(trim(p_code)) and is_active limit 1;
$$;
grant execute on function public.centre_for_code(text) to anon, authenticated;

-- A new sign-up that carries a centre code gets a draft trainer profile at that centre (no role until it is verified).
create or replace function app.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tc uuid;
begin
  insert into public.profiles (id, email, full_name, phone)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.email), nullif(new.raw_user_meta_data ->> 'phone', ''))
  on conflict (id) do nothing;
  if coalesce(new.raw_user_meta_data ->> 'trainer_tc_code', '') <> '' then
    select id into v_tc from public.training_centres where upper(code) = upper(trim(new.raw_user_meta_data ->> 'trainer_tc_code')) and is_active;
    if v_tc is not null then
      insert into public.trainers (user_id, tc_id, full_name, mobile, email)
      values (new.id, v_tc, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
              case when (new.raw_user_meta_data ->> 'phone') ~ '^[0-9]{10}$' then new.raw_user_meta_data ->> 'phone' end, new.email);
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- finding a centre by its code (signed-in users)
create or replace function public.find_centre_by_code(p_code text)
returns table (id uuid, code text, name text) language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.name from public.training_centres c where upper(c.code) = upper(trim(p_code)) and c.is_active limit 1;
$$;
grant execute on function public.find_centre_by_code(text) to authenticated;

-- ---------------------------------------------------------------- moving to another centre
create table public.trainer_transfers (
  id            uuid primary key default gen_random_uuid(),
  trainer_id    uuid not null references public.trainers(id) on delete cascade,
  from_tc_id    uuid not null references public.training_centres(id),
  to_tc_id      uuid not null references public.training_centres(id),
  reason        text,
  status        text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  requested_at  timestamptz not null default now(),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text,
  check (from_tc_id <> to_tc_id)
);
create unique index trainer_transfers_one_pending on public.trainer_transfers (trainer_id) where status = 'pending';
alter table public.trainer_transfers enable row level security;

create or replace function app.is_trainer_user(p_trainer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trainers t where t.id = p_trainer and t.user_id = auth.uid());
$$;

create policy trainer_transfers_read on public.trainer_transfers for select to authenticated
  using (app.is_trainer_user(trainer_id) or app.can_view_trainer_tc(from_tc_id) or app.can_manage_trainer(to_tc_id));
create policy trainer_transfers_insert on public.trainer_transfers for insert to authenticated
  with check (app.is_trainer_user(trainer_id) and status = 'pending');
create policy trainer_transfers_update on public.trainer_transfers for update to authenticated
  using (app.is_trainer_user(trainer_id) or app.can_verify_trainer(from_tc_id))
  with check (app.is_trainer_user(trainer_id) or app.can_verify_trainer(from_tc_id));

create or replace function app.trainer_transfers_ins()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.trainers;
begin
  select * into t from public.trainers where id = new.trainer_id;
  new.from_tc_id := t.tc_id;
  new.status := 'pending'; new.requested_at := now(); new.decided_by := null; new.decided_at := null; new.decision_note := null;
  if new.to_tc_id = t.tc_id then raise exception 'You already belong to this centre'; end if;
  if not exists (select 1 from public.training_centres where id = new.to_tc_id and is_active) then raise exception 'The centre is not active'; end if;
  return new;
end;
$$;
create trigger trainer_transfers_ins_trg before insert on public.trainer_transfers for each row execute function app.trainer_transfers_ins();

create or replace function app.trainer_transfers_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner boolean := app.is_trainer_user(old.trainer_id); v_open text; t public.trainers;
begin
  if (to_jsonb(new) - array['status','decided_by','decided_at','decision_note']) is distinct from (to_jsonb(old) - array['status','decided_by','decided_at','decision_note']) then
    raise exception 'A transfer request cannot be edited';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'pending' then raise exception 'This request is already closed'; end if;
    if new.status = 'cancelled' then
      if not v_owner then raise exception 'Only the trainer can cancel his request'; end if;
    elsif new.status in ('approved','rejected') then
      if v_owner or not app.can_verify_trainer(old.from_tc_id) then raise exception 'Only the Centre Manager of the current centre or the AVP can decide this request'; end if;
      if new.status = 'rejected' and coalesce(new.decision_note, '') = '' then raise exception 'Give a reason when rejecting a request'; end if;
      new.decided_by := auth.uid(); new.decided_at := now();
      if new.status = 'approved' then
        select string_agg(b.code, ', ' order by b.start_date) into v_open from public.batches b where b.trainer_id = old.trainer_id and b.end_date >= current_date;
        if v_open is not null then
          raise exception 'The trainer is on running or coming batches (%). Put another trainer on each of them first', v_open;
        end if;
        select * into t from public.trainers where id = old.trainer_id;
        perform set_config('app.trainer_transfer', '1', true);
        update public.trainers set tc_id = old.to_tc_id where id = old.trainer_id;
        perform set_config('app.trainer_transfer', '', true);
        if t.user_id is not null then
          delete from public.user_scopes where user_id = t.user_id and role_code = 'TC_TRAINER' and scope_type = 'tc' and scope_id = old.from_tc_id;
          if t.status = 'verified' then
            insert into public.user_scopes (user_id, role_code, scope_type, scope_id) values (t.user_id, 'TC_TRAINER', 'tc', old.to_tc_id) on conflict do nothing;
          end if;
        end if;
      end if;
    else
      raise exception 'Invalid status change';
    end if;
  end if;
  return new;
end;
$$;
create trigger trainer_transfers_guard_trg before update on public.trainer_transfers for each row execute function app.trainer_transfers_guard();

create or replace function app.trainer_transfers_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.trainers; v_to text;
begin
  select * into t from public.trainers where id = new.trainer_id;
  select name into v_to from public.training_centres where id = new.to_tc_id;
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, kind, message)
    select distinct us.user_id, 'action', 'Trainer ' || t.full_name || ' (' || t.code || ') asks to move to ' || v_to || '. Please approve or reject.'
    from public.user_scopes us join public.profiles p on p.id = us.user_id and p.is_active
    where us.role_code = 'TC_CM' and us.scope_type = 'tc' and us.scope_id = new.from_tc_id;
  elsif new.status in ('approved','rejected') and t.user_id is not null then
    insert into public.notifications (user_id, kind, message)
    values (t.user_id, 'info', 'Your request to move to ' || v_to || ' was ' || new.status || '.' || case when new.status = 'rejected' then ' Reason: ' || coalesce(new.decision_note, '-') else ' Sign out and sign in again to see the change.' end);
  end if;
  return new;
end;
$$;
create trigger trainer_transfers_notify_trg after insert or update on public.trainer_transfers for each row execute function app.trainer_transfers_notify();
create trigger audit_trainer_transfers after insert or update or delete on public.trainer_transfers for each row execute function app.audit_row();

-- ---------------------------------------------------------------- the trainer of a batch
alter table public.batches add column if not exists trainer_id uuid references public.trainers(id);
create index if not exists batches_trainer_idx on public.batches (trainer_id);

create table public.batch_trainers (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batches(id) on delete cascade,
  trainer_id  uuid not null references public.trainers(id),
  assigned_on date not null default current_date,
  released_on date,
  assigned_by uuid default auth.uid() references public.profiles(id),
  reason      text
);
create index batch_trainers_batch_idx on public.batch_trainers (batch_id);
alter table public.batch_trainers enable row level security;
create policy batch_trainers_read on public.batch_trainers for select to authenticated
  using (exists (select 1 from public.batches b where b.id = batch_id and app.can_access_tc(b.tc_id)));
create trigger audit_batch_trainers after insert or update or delete on public.batch_trainers for each row execute function app.audit_row();

create or replace function app.batches_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.projects%rowtype; tc public.training_centres%rowtype; tr public.trainers%rowtype;
begin
  if tg_op = 'INSERT' and coalesce(new.code, '') = '' then
    new.code := 'B-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.batch_code_seq')::text, 5, '0');
  end if;
  if tg_op = 'UPDATE' and (new.project_id, new.tc_id, new.job_role_id) is distinct from (old.project_id, old.tc_id, old.job_role_id) then
    raise exception 'The project, centre and job role of a batch cannot be changed';
  end if;
  select * into p from public.projects where id = new.project_id;
  select * into tc from public.training_centres where id = new.tc_id;
  if tg_op = 'INSERT' and not tc.is_active then raise exception 'This centre is closed. Batches can be created only at an active centre'; end if;
  if tg_op = 'INSERT' and not (p.status = 'active' or (p.status in ('revising','pending_approval') and p.resume_status = 'active')) then raise exception 'Batches can be created only for an approved (active) project'; end if;
  if not exists (select 1 from public.project_job_roles j where j.id = new.job_role_id and j.project_id = new.project_id) then
    raise exception 'The job role does not belong to this project';
  end if;
  if not exists (select 1 from public.tc_projects x where x.tc_id = new.tc_id and x.project_id = new.project_id) then
    raise exception 'This centre is not mapped to the project';
  end if;
  if not exists (select 1 from public.tc_job_roles x where x.tc_id = new.tc_id and x.job_role_id = new.job_role_id) then
    raise exception 'This centre is not set up to run this job role. The AVP adds the job role to the centre first';
  end if;
  if new.residential_candidates > 0 and not (tc.offers_residential and p.stay_type <> 'non_residential') then
    raise exception 'Residential candidates need a residential project and a centre that offers the residential facility';
  end if;
  if p.stay_type = 'residential' and new.residential_candidates <> new.candidates then
    raise exception 'In a residential project every candidate of the batch is residential';
  end if;
  -- every new batch has a verified trainer of its own centre; a trainer can be changed only with app.assign_batch_trainer
  if tg_op = 'INSERT' and new.trainer_id is null then
    raise exception 'Choose the trainer of the batch. Only a verified trainer of this centre can be chosen';
  end if;
  if new.trainer_id is not null and (tg_op = 'INSERT' or new.trainer_id is distinct from old.trainer_id) then
    if tg_op = 'UPDATE' and coalesce(current_setting('app.batch_trainer', true), '') <> '1' then
      raise exception 'Use Change trainer to put another trainer on a batch';
    end if;
    select * into tr from public.trainers where id = new.trainer_id;
    if tr.id is null or tr.status <> 'verified' then raise exception 'The trainer must have a verified profile'; end if;
    if tr.tc_id <> new.tc_id then raise exception 'The trainer belongs to another centre'; end if;
  end if;
  if tg_op = 'UPDATE' and new.trainer_id is null and old.trainer_id is not null then
    raise exception 'A batch cannot be left without a trainer. Put another trainer on it';
  end if;
  new.updated_at := now();
  return new;
end;
$$;


create or replace function app.batches_trainer_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.trainer_id is not null and (tg_op = 'INSERT' or new.trainer_id is distinct from old.trainer_id) then
    if tg_op = 'UPDATE' then
      update public.batch_trainers set released_on = current_date where batch_id = new.id and released_on is null;
    end if;
    insert into public.batch_trainers (batch_id, trainer_id, reason)
    values (new.id, new.trainer_id, nullif(current_setting('app.batch_trainer_reason', true), ''));
  end if;
  return null;
end;
$$;
create trigger batches_trainer_history_trg after insert or update on public.batches for each row execute function app.batches_trainer_history();

-- The Centre Manager (or TC Admin / AVP) puts another trainer on a batch, with a reason (for example: the trainer left the centre).
create or replace function public.assign_batch_trainer(p_batch uuid, p_trainer uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.can_manage_trainer(b.tc_id) then raise exception 'Only the centre team or the AVP can change the trainer of a batch'; end if;
  if b.trainer_id = p_trainer then raise exception 'This trainer is already on the batch'; end if;
  if b.trainer_id is not null and coalesce(trim(p_reason), '') = '' then raise exception 'Give the reason for changing the trainer'; end if;
  perform set_config('app.batch_trainer', '1', true);
  perform set_config('app.batch_trainer_reason', coalesce(trim(p_reason), ''), true);
  update public.batches set trainer_id = p_trainer where id = p_batch;
  perform set_config('app.batch_trainer', '', true);
  perform set_config('app.batch_trainer_reason', '', true);
end;
$$;
grant execute on function public.assign_batch_trainer(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- file store
insert into storage.buckets (id, name, public) values ('trainer-docs', 'trainer-docs', false) on conflict (id) do nothing;
-- files live under <trainer id>/<file name>
create policy trainer_docs_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'trainer-docs' and app.trainer_can_view(app.tc_id_from_path(name)));
create policy trainer_docs_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trainer-docs' and app.trainer_can_edit(app.tc_id_from_path(name)));
create policy trainer_docs_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trainer-docs' and app.trainer_can_edit(app.tc_id_from_path(name)));
