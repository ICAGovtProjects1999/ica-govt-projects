-- 033: one task, one login. Removes the overlap between the AVP, the Centre Manager and TC Admin/MIS.
--   TC Admin/MIS : data entry - candidates, batches, enrolment, submit, trainer registration, trainer on batch
--   Centre Manager: verifies trainers, approves batches, raises payment/rent/retainer requests, opens earlier days
--   AVP           : approves (payments, retainer amount, centres, transfers) and views the rest
-- Run once, after 032, with the role set to postgres.

create or replace function app.can_manage_candidates(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_role('TC_ADMIN_MIS') and app.can_access_tc(p_tc);
$$;

create or replace function app.can_manage_trainer(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS']) and app.can_access_tc(p_tc);
$$;
-- verifying a trainer profile: the Centre Manager only
create or replace function app.can_verify_profile(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_role('TC_CM') and app.can_access_tc(p_tc);
$$;
-- deciding a trainer's centre change stays with the current centre's Centre Manager or the AVP (can_verify_trainer)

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
      if not app.can_verify_profile(old.tc_id) then raise exception 'Only the Centre Manager can verify a trainer'; end if;
      new.verified_by := auth.uid(); new.verified_at := now(); new.return_note := null;
      if new.user_id is not null then
        insert into public.user_scopes (user_id, role_code, scope_type, scope_id) values (new.user_id, 'TC_TRAINER', 'tc', new.tc_id) on conflict do nothing;
      end if;
    elsif old.status in ('submitted','verified') and new.status = 'returned' then
      if not app.can_verify_profile(old.tc_id) then raise exception 'Only the Centre Manager can return a profile'; end if;
      if coalesce(new.return_note,'') = '' then raise exception 'Give a reason when returning a profile'; end if;
    else
      raise exception 'Invalid status change: % to %', old.status, new.status;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.assign_batch_trainer(p_batch uuid, p_trainer uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_ADMIN_MIS']) then raise exception 'Only TC Admin / MIS puts a trainer on a batch'; end if;
  if b.trainer_id = p_trainer then raise exception 'This trainer is already on the batch'; end if;
  if b.trainer_id is not null and coalesce(trim(p_reason), '') = '' then raise exception 'Give the reason for changing the trainer'; end if;
  perform set_config('app.batch_trainer', '1', true);
  perform set_config('app.batch_trainer_reason', coalesce(trim(p_reason), ''), true);
  update public.batches set trainer_id = p_trainer where id = p_batch;
  perform set_config('app.batch_trainer', '', true);
  perform set_config('app.batch_trainer_reason', '', true);
end;
$$;

drop policy if exists batches_insert on public.batches;
drop policy if exists batches_update on public.batches;
create policy batches_insert on public.batches for insert to authenticated
  with check (app.has_role('TC_ADMIN_MIS') and app.can_access_tc(tc_id) and created_by = auth.uid());
create policy batches_update on public.batches for update to authenticated
  using (app.has_role('TC_ADMIN_MIS') and app.can_access_tc(tc_id))
  with check (app.has_role('TC_ADMIN_MIS') and app.can_access_tc(tc_id));

create or replace function public.submit_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches; n integer; r integer;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_ADMIN_MIS']) then raise exception 'Only TC Admin / MIS can submit a batch'; end if;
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
  if not app.batch_actor_ok(b.tc_id, array['TC_CM']) then raise exception 'Only the Centre Manager can approve a batch'; end if;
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
  if not app.batch_actor_ok(b.tc_id, array['TC_CM']) then raise exception 'Only the Centre Manager can return a batch'; end if;
  if b.batch_stage <> 'submitted' then raise exception 'The batch is not waiting for approval'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Give the reason for returning'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set batch_stage = 'enrolment', return_note = trim(p_note) where id = p_batch;
  perform set_config('app.batch_stage', '', true);
  perform app.notify_role('TC_ADMIN_MIS', b.tc_id, 'action', 'Batch ' || b.code || ' was returned: ' || trim(p_note));
end;
$$;

create or replace function public.reopen_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch;
  if b.id is null then raise exception 'Batch not found'; end if;
  if not app.batch_actor_ok(b.tc_id, array['TC_CM','TC_ADMIN_MIS']) then raise exception 'Only the Centre Manager or TC Admin / MIS can reopen a batch'; end if;
  if b.batch_stage = 'enrolment' then raise exception 'The batch is already open for editing'; end if;
  if b.batch_stage = 'live' and b.start_date <= current_date then raise exception 'The batch has started and can no longer be edited'; end if;
  perform set_config('app.batch_stage', '1', true);
  update public.batches set batch_stage = 'enrolment', submitted_at = null, submitted_by = null, approved_at = null, approved_by = null where id = p_batch;
  perform set_config('app.batch_stage', '', true);
end;
$$;

create or replace function app.can_progress_batch(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.is_batch_trainer(p_batch) or exists (select 1 from public.batches b where b.id = p_batch and app.batch_actor_ok(b.tc_id, array['TC_ADMIN_MIS']));
$$;
drop policy if exists open_days_write on public.attendance_open_days;
create policy open_days_write on public.attendance_open_days for all to authenticated
  using (exists (select 1 from public.batches b where b.id = batch_id and app.batch_actor_ok(b.tc_id, array['TC_CM'])))
  with check (exists (select 1 from public.batches b where b.id = batch_id and app.batch_actor_ok(b.tc_id, array['TC_CM'])));
drop policy if exists batch_media_insert_f on storage.objects;
drop policy if exists batch_media_delete_f on storage.objects;
create policy batch_media_insert_f on storage.objects for insert to authenticated
  with check (bucket_id = 'batch-media' and app.has_any_role(array['TC_TRAINER','TC_ADMIN_MIS']) and app.can_access_tc(app.tc_id_from_path(name)));
create policy batch_media_delete_f on storage.objects for delete to authenticated
  using (bucket_id = 'batch-media' and app.has_any_role(array['TC_TRAINER','TC_ADMIN_MIS']) and app.can_access_tc(app.tc_id_from_path(name)));

create or replace function app.finance_raise(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_role('TC_CM') and app.can_access_tc(p_tc);
$$;

-- retainer amount: the Centre Manager enters it (the AVP approves)
drop policy if exists trainer_agreements_update on public.trainer_agreements;
create policy trainer_agreements_update on public.trainer_agreements for update to authenticated
  using ((app.has_role('TC_CM') and app.can_access_tc(tc_id)) or (app.has_role('ZONE_COMMANDER') and app.can_access_tc(tc_id)))
  with check ((app.has_role('TC_CM') and app.can_access_tc(tc_id)) or (app.has_role('ZONE_COMMANDER') and app.can_access_tc(tc_id)));

create or replace function app.trainer_agreements_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare sys boolean := coalesce(current_setting('app.agreement_system', true), '') = '1';
begin
  if tg_op = 'INSERT' then
    new.code := 'RA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.trainer_agreement_seq')::text, 5, '0');
    new.status := 'draft';
    return new;
  end if;
  if (new.batch_id, new.trainer_id, new.tc_id) is distinct from (old.batch_id, old.trainer_id, old.tc_id) then
    raise exception 'The batch, trainer and centre of an agreement cannot be changed';
  end if;
  new.updated_at := now();
  if sys then return new; end if;
  if old.status = 'terminated' then raise exception 'This agreement is closed'; end if;
  if new.status = 'terminated' then raise exception 'An agreement is closed automatically when the trainer of the batch is changed'; end if;
  if old.status <> 'draft' and (new.amount, new.tds_percent, new.terms) is distinct from (old.amount, old.tds_percent, old.terms) then
    raise exception 'The amount can be changed only while the agreement is a draft';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'draft' and new.status = 'submitted' then
      if not (app.has_role('TC_CM') and app.can_access_tc(old.tc_id)) then raise exception 'Only the Centre Manager can send the amount for approval'; end if;
      if new.amount is null then raise exception 'Enter the retainer amount first'; end if;
      new.submitted_at := now(); new.return_note := null;
    elsif old.status = 'submitted' and new.status = 'approved' then
      if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can approve the amount'; end if;
      new.approved_by := auth.uid(); new.approved_at := now();
    elsif old.status = 'submitted' and new.status = 'draft' then
      if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can return the amount'; end if;
      if coalesce(trim(new.return_note), '') = '' then raise exception 'Give the reason for returning'; end if;
    elsif old.status = 'approved' and new.status = 'signed' then
      if not (app.has_role('TC_CM') and app.can_access_tc(old.tc_id)) then raise exception 'Only the Centre Manager can upload the signed agreement'; end if;
      if coalesce(new.signed_path, '') = '' then raise exception 'Upload the signed agreement'; end if;
    else
      raise exception 'This change of status is not allowed';
    end if;
  end if;
  return new;
end;
$$;

create or replace function app.tc_rent_agreements_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'RENT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.rent_agreement_seq')::text, 5, '0');
    new.status := 'draft'; new.signed_path := null; new.signed_file_name := null; new.signed_on := null;
    return new;
  end if;
  new.updated_at := now();
  if not app.finance_raise(old.tc_id) and not (old.status = 'signed' and new.status = 'terminated') then raise exception 'Only the Centre Manager prepares the rent agreement. The AVP can close a signed one'; end if;
  if new.tc_id <> old.tc_id then raise exception 'The centre of an agreement cannot be changed'; end if;
  if old.status = 'terminated' then raise exception 'This agreement is closed'; end if;
  if old.status = 'draft' and new.status = 'signed' and coalesce(new.signed_path, '') = '' then raise exception 'Upload the signed agreement'; end if;
  if old.status = 'draft' and new.status = 'terminated' then raise exception 'A draft can be deleted instead'; end if;
  if old.status = 'signed' then
    if new.status = 'terminated' then
      if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can close a signed agreement'; end if;
    elsif new.status = 'signed' then
      if to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at' then raise exception 'A signed agreement cannot be changed'; end if;
    else raise exception 'This change of status is not allowed';
    end if;
  end if;
  return new;
end;
$$;

drop policy if exists rent_agr_update on public.tc_rent_agreements;
create policy rent_agr_update on public.tc_rent_agreements for update to authenticated
  using (app.finance_raise(tc_id) or (app.has_role('ZONE_COMMANDER') and app.can_access_tc(tc_id)))
  with check (app.finance_raise(tc_id) or (app.has_role('ZONE_COMMANDER') and app.can_access_tc(tc_id)));

-- security deposits: recorded by the Centre Manager, confirmed by Accounts
drop policy if exists deposits_insert on public.tc_deposits;
drop policy if exists deposits_update on public.tc_deposits;
drop policy if exists deposits_delete on public.tc_deposits;
create policy deposits_insert on public.tc_deposits for insert to authenticated with check (app.has_role('TC_CM') and app.can_access_tc(tc_id));
create policy deposits_update on public.tc_deposits for update to authenticated
  using ((app.has_any_role(array['TC_CM','ACCOUNTS'])) and app.can_access_tc(tc_id))
  with check ((app.has_any_role(array['TC_CM','ACCOUNTS'])) and app.can_access_tc(tc_id));
create policy deposits_delete on public.tc_deposits for delete to authenticated using (app.has_role('TC_CM') and app.can_access_tc(tc_id) and status = 'recorded');

-- payment requests: raised by the Centre Manager only
drop policy if exists pay_req_insert on public.tc_payment_requests;
create policy pay_req_insert on public.tc_payment_requests for insert to authenticated with check (app.has_role('TC_CM') and app.can_access_tc(tc_id));

create or replace function app.tc_payment_requests_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare a public.trainer_agreements; r public.tc_rent_agreements; b public.batches; t public.trainers; stage_ok boolean;
begin
  if tg_op = 'INSERT' then
    if not app.has_role('TC_CM') then raise exception 'Only the Centre Manager can raise a payment request'; end if;
    new.code := 'PR-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.payment_request_seq')::text, 5, '0');
    new.status := 'requested'; new.requested_at := now();
    if new.kind = 'trainer_retainer' then
      select * into a from public.trainer_agreements where id = new.agreement_id;
      if a.id is null then raise exception 'Agreement not found'; end if;
      select * into b from public.batches where id = a.batch_id;
      select * into t from public.trainers where id = a.trainer_id;
      if not (a.status = 'signed' or (a.status = 'terminated' and a.approved_at is not null)) then
        raise exception 'The retainership agreement must be approved and its signed copy uploaded before a payment can be requested';
      end if;
      if a.status = 'signed' and b.end_date > current_date then raise exception 'The payment can be requested only after the batch end date (%)', b.end_date; end if;
      if new.gross_amount > a.amount then raise exception 'The amount cannot be more than the agreement amount (Rs %)', a.amount; end if;
      new.tc_id := a.tc_id;
      new.description := coalesce(new.description, 'Trainer retainer - batch ' || b.code || ' - ' || t.full_name);
      new.payee_name := coalesce(t.bank_holder, t.full_name); new.payee_pan := t.pan_no; new.payee_bank_name := t.bank_name;
      new.payee_account_no := t.bank_account_no; new.payee_ifsc := t.bank_ifsc;
    else
      select * into r from public.tc_rent_agreements where id = new.rent_agreement_id;
      if r.id is null then raise exception 'Rent agreement not found'; end if;
      if r.status <> 'signed' then raise exception 'The rent agreement must be signed and uploaded before a payment can be requested'; end if;
      new.tc_id := r.tc_id;
      if new.kind = 'rent' then
        new.rent_month := date_trunc('month', new.rent_month)::date;
        if new.rent_month < date_trunc('month', r.start_date)::date or new.rent_month > r.end_date then raise exception 'This month is outside the rent agreement period'; end if;
        new.description := coalesce(new.description, 'Rent for ' || to_char(new.rent_month, 'Mon YYYY') || ' - ' || r.landlord_name);
      elsif new.kind = 'landlord_deposit' then
        if r.security_deposit <= 0 then raise exception 'This agreement has no landlord security deposit'; end if;
        if new.gross_amount > r.security_deposit then raise exception 'The amount cannot be more than the deposit in the agreement (Rs %)', r.security_deposit; end if;
        new.description := coalesce(new.description, 'Security deposit to landlord - ' || r.landlord_name);
      else
        if r.advance_rent <= 0 then raise exception 'This agreement has no advance rent'; end if;
        if new.gross_amount > r.advance_rent then raise exception 'The amount cannot be more than the advance rent in the agreement (Rs %)', r.advance_rent; end if;
        new.description := coalesce(new.description, 'Advance rent to landlord - ' || r.landlord_name);
      end if;
      new.payee_name := coalesce(r.landlord_bank_holder, r.landlord_name); new.payee_pan := r.landlord_pan; new.payee_bank_name := r.landlord_bank_name;
      new.payee_account_no := r.landlord_account_no; new.payee_ifsc := r.landlord_ifsc;
    end if;
    new.tds_amount := round(new.gross_amount * new.tds_percent / 100, 2);
    new.net_amount := new.gross_amount - new.tds_amount;
    new.avp_by := null; new.accounts_by := null; new.paid_by := null;
    return new;
  end if;

  if (new.tc_id, new.kind, new.agreement_id, new.rent_agreement_id, new.rent_month, new.gross_amount, new.tds_percent, new.tds_amount, new.net_amount,
      new.payee_name, new.payee_account_no, new.payee_ifsc, new.requested_by, new.code)
     is distinct from
     (old.tc_id, old.kind, old.agreement_id, old.rent_agreement_id, old.rent_month, old.gross_amount, old.tds_percent, old.tds_amount, old.net_amount,
      old.payee_name, old.payee_account_no, old.payee_ifsc, old.requested_by, old.code) then
    raise exception 'The details of a payment request cannot be changed. Cancel it and raise a new one';
  end if;
  if new.status is not distinct from old.status then raise exception 'Nothing to change'; end if;

  if old.status = 'requested' and new.status = 'approved' then
    if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can approve a payment request'; end if;
    new.avp_by := auth.uid(); new.avp_at := now();
  elsif old.status = 'approved' and new.status = 'verified' then
    if not (app.has_role('ACCOUNTS') and app.can_access_tc(old.tc_id)) then raise exception 'Only the Accounts team can verify an approved request'; end if;
    new.accounts_by := auth.uid(); new.accounts_at := now();
  elsif old.status = 'verified' and new.status = 'paid' then
    if not (app.has_role('PAYMENT') and app.can_access_tc(old.tc_id)) then raise exception 'Only the Payment team can mark a request as paid'; end if;
    if coalesce(trim(new.paid_utr), '') = '' then raise exception 'Enter the UTR / transaction reference'; end if;
    new.paid_by := auth.uid(); new.paid_at := now(); new.paid_date := coalesce(new.paid_date, current_date);
  elsif new.status = 'rejected' and old.status in ('requested','approved','verified') then
    stage_ok := case old.status
      when 'requested' then app.has_role('ZONE_COMMANDER')
      when 'approved' then app.has_role('ACCOUNTS')
      else app.has_role('PAYMENT') end;
    if not (stage_ok and app.can_access_tc(old.tc_id)) then raise exception 'You cannot reject a request at this stage'; end if;
    if coalesce(trim(new.reject_note), '') = '' then raise exception 'Give the reason for rejecting'; end if;
    new.rejected_stage := old.status;
  elsif new.status = 'cancelled' and old.status = 'requested' then
    if not (old.requested_by = auth.uid() or (app.has_role('TC_CM') and app.can_access_tc(old.tc_id))) then raise exception 'Only the person who raised the request can cancel it'; end if;
  else
    raise exception 'This change of status is not allowed';
  end if;
  return new;
end;
$$;

-- finance documents (agreements, signed copies): uploaded by the Centre Manager
drop policy if exists finance_docs_insert on storage.objects;
drop policy if exists finance_docs_delete on storage.objects;
create policy finance_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'finance-docs' and app.has_role('TC_CM') and app.can_access_tc(app.tc_id_from_path(name)));
create policy finance_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'finance-docs' and app.has_role('TC_CM') and app.can_access_tc(app.tc_id_from_path(name)));
