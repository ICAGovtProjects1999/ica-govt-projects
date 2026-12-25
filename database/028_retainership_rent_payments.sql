-- 028: trainer retainership agreements (PM Vishwakarma batches only), centre rent agreements, centre security-deposit ledger
-- and the payment-request chain  Centre Manager -> AVP -> Accounts -> Payment.
-- Run once on top of 025-027 (needs the Supabase storage schema).

create sequence if not exists public.trainer_agreement_seq;
create sequence if not exists public.rent_agreement_seq;
create sequence if not exists public.payment_request_seq;

-- ---------------------------------------------------------------- who can see money matters of a centre
create or replace function app.finance_view(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER','HO_ADMIN','ACCOUNTS','PAYMENT','AUDIT','MANAGEMENT']) and app.can_access_tc(p_tc);
$$;
create or replace function app.finance_raise(p_tc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(p_tc);
$$;

-- one notification per person who holds a role for the centre
create or replace function app.notify_role(p_role text, p_tc uuid, p_kind text, p_msg text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, message)
  select distinct us.user_id, p_kind, p_msg
  from public.user_scopes us
  join public.profiles p on p.id = us.user_id and p.is_active
  join public.training_centres tc on tc.id = p_tc
  left join public.states s on s.id = tc.state_id
  where us.role_code = p_role and (
       us.scope_type = 'global'
    or (us.scope_type = 'tc' and us.scope_id = tc.id)
    or (us.scope_type = 'tp' and us.scope_id = tc.tp_id)
    or (us.scope_type = 'state' and us.scope_id = tc.state_id)
    or (us.scope_type = 'zone' and us.scope_id = s.zone_id));
$$;

-- ================================================================ trainer retainership agreement
create table public.trainer_agreements (
  id               uuid primary key default gen_random_uuid(),
  code             text unique,
  batch_id         uuid not null references public.batches(id) on delete cascade,
  trainer_id       uuid not null references public.trainers(id),
  tc_id            uuid not null references public.training_centres(id),
  amount           numeric(12,2) check (amount is null or amount > 0),
  tds_percent      numeric(5,2) not null default 10 check (tds_percent >= 0 and tds_percent <= 100),
  terms            text,
  status           text not null default 'draft' check (status in ('draft','submitted','approved','signed','terminated')),
  return_note      text,
  submitted_at     timestamptz,
  approved_by      uuid references public.profiles(id),
  approved_at      timestamptz,
  signed_on        date,
  signed_file_name text,
  signed_path      text,
  terminated_on    date,
  termination_reason text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index trainer_agreements_batch_idx on public.trainer_agreements (batch_id);
create index trainer_agreements_tc_idx on public.trainer_agreements (tc_id);
alter table public.trainer_agreements enable row level security;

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
      if not app.can_manage_trainer(old.tc_id) then raise exception 'Only the centre team or the AVP can send the amount for approval'; end if;
      if new.amount is null then raise exception 'Enter the retainer amount first'; end if;
      new.submitted_at := now(); new.return_note := null;
    elsif old.status = 'submitted' and new.status = 'approved' then
      if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can approve the amount'; end if;
      new.approved_by := auth.uid(); new.approved_at := now();
    elsif old.status = 'submitted' and new.status = 'draft' then
      if not (app.has_role('ZONE_COMMANDER') and app.can_access_tc(old.tc_id)) then raise exception 'Only the AVP can return the amount'; end if;
      if coalesce(trim(new.return_note), '') = '' then raise exception 'Give the reason for returning'; end if;
    elsif old.status = 'approved' and new.status = 'signed' then
      if not app.can_manage_trainer(old.tc_id) then raise exception 'Only the centre team or the AVP can upload the signed agreement'; end if;
      if coalesce(new.signed_path, '') = '' then raise exception 'Upload the signed agreement'; end if;
    else
      raise exception 'This change of status is not allowed';
    end if;
  end if;
  return new;
end;
$$;
create trigger trainer_agreements_guard_trg before insert or update on public.trainer_agreements for each row execute function app.trainer_agreements_guard();

create or replace function app.trainer_agreements_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches; t text;
begin
  select * into b from public.batches where id = new.batch_id;
  t := 'retainership agreement ' || new.code || ' (batch ' || coalesce(b.code, '') || ')';
  if tg_op = 'INSERT' then
    perform app.notify_role('TC_CM', new.tc_id, 'action', 'New ' || t || ': enter the retainer amount of the trainer.');
  elsif new.status is distinct from old.status then
    if new.status = 'submitted' then perform app.notify_role('ZONE_COMMANDER', new.tc_id, 'action', 'The retainer amount of ' || t || ' is waiting for your approval.');
    elsif new.status = 'approved' then perform app.notify_role('TC_CM', new.tc_id, 'action', 'The amount of ' || t || ' is approved. Download the agreement, get it signed and upload it.');
    elsif new.status = 'draft' then perform app.notify_role('TC_CM', new.tc_id, 'action', 'The amount of ' || t || ' was returned: ' || coalesce(new.return_note, '-'));
    end if;
  end if;
  return null;
end;
$$;
create trigger trainer_agreements_notify_trg after insert or update on public.trainer_agreements for each row execute function app.trainer_agreements_notify();
create trigger audit_trainer_agreements after insert or update or delete on public.trainer_agreements for each row execute function app.audit_row();

create policy trainer_agreements_read on public.trainer_agreements for select to authenticated
  using (app.finance_view(tc_id) or exists (select 1 from public.trainers t where t.id = trainer_id and t.user_id = auth.uid()));
create policy trainer_agreements_update on public.trainer_agreements for update to authenticated
  using (app.can_manage_trainer(tc_id)) with check (app.can_manage_trainer(tc_id));

-- A PM Vishwakarma batch gets a draft agreement whenever a trainer is put on it; the earlier trainer's agreement is closed.
create or replace function app.batches_agreement_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.trainer_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.trainer_id is not distinct from old.trainer_id then return null; end if;
  if not exists (select 1 from public.projects p join public.schemes s on s.id = p.scheme_id where p.id = new.project_id and s.code = 'PMV') then return null; end if;
  perform set_config('app.agreement_system', '1', true);
  update public.trainer_agreements set status = 'terminated', terminated_on = current_date,
         termination_reason = coalesce(nullif(current_setting('app.batch_trainer_reason', true), ''), 'Trainer of the batch changed')
   where batch_id = new.id and status <> 'terminated';
  perform set_config('app.agreement_system', '', true);
  insert into public.trainer_agreements (batch_id, trainer_id, tc_id) values (new.id, new.trainer_id, new.tc_id);
  return null;
end;
$$;
create trigger batches_agreement_trg_trg after insert or update on public.batches for each row execute function app.batches_agreement_trg();

-- batches that already have a trainer
insert into public.trainer_agreements (batch_id, trainer_id, tc_id)
select b.id, b.trainer_id, b.tc_id from public.batches b
where b.trainer_id is not null
  and exists (select 1 from public.projects p join public.schemes s on s.id = p.scheme_id where p.id = b.project_id and s.code = 'PMV')
  and not exists (select 1 from public.trainer_agreements a where a.batch_id = b.id);

-- ================================================================ rent agreement of a centre
create table public.tc_rent_agreements (
  id                  uuid primary key default gen_random_uuid(),
  code                text unique,
  tc_id               uuid not null references public.training_centres(id),
  landlord_name       text not null,
  landlord_address    text,
  landlord_pan        text check (landlord_pan is null or landlord_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  landlord_mobile     text,
  landlord_bank_holder text,
  landlord_bank_name  text,
  landlord_account_no text,
  landlord_ifsc       text check (landlord_ifsc is null or landlord_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  tenant_name         text not null default 'ICA Edu Skills Pvt. Ltd.',
  tenant_address      text,
  premises_address    text not null,
  area_sqft           numeric(10,2) check (area_sqft is null or area_sqft > 0),
  purpose             text not null default 'Skill training centre',
  start_date          date not null,
  end_date            date not null,
  monthly_rent        numeric(12,2) not null check (monthly_rent > 0),
  rent_due_day        integer not null default 5 check (rent_due_day between 1 and 28),
  escalation_percent  numeric(5,2) not null default 0 check (escalation_percent >= 0 and escalation_percent <= 100),
  lockin_months       integer not null default 0 check (lockin_months >= 0),
  notice_months       integer not null default 1 check (notice_months >= 0),
  security_deposit    numeric(12,2) not null default 0 check (security_deposit >= 0),
  advance_rent        numeric(12,2) not null default 0 check (advance_rent >= 0),
  tds_percent         numeric(5,2) not null default 10 check (tds_percent >= 0 and tds_percent <= 100),
  status              text not null default 'draft' check (status in ('draft','signed','terminated')),
  signed_on           date,
  signed_file_name    text,
  signed_path         text,
  created_by          uuid default auth.uid() references public.profiles(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (end_date > start_date)
);
create index tc_rent_agreements_tc_idx on public.tc_rent_agreements (tc_id);
alter table public.tc_rent_agreements enable row level security;

create or replace function app.tc_rent_agreements_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'RENT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.rent_agreement_seq')::text, 5, '0');
    new.status := 'draft'; new.signed_path := null; new.signed_file_name := null; new.signed_on := null;
    return new;
  end if;
  new.updated_at := now();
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
create trigger tc_rent_agreements_guard_trg before insert or update on public.tc_rent_agreements for each row execute function app.tc_rent_agreements_guard();
create trigger audit_tc_rent_agreements after insert or update or delete on public.tc_rent_agreements for each row execute function app.audit_row();

create policy rent_agr_read on public.tc_rent_agreements for select to authenticated using (app.finance_view(tc_id));
create policy rent_agr_insert on public.tc_rent_agreements for insert to authenticated with check (app.finance_raise(tc_id));
create policy rent_agr_update on public.tc_rent_agreements for update to authenticated using (app.finance_raise(tc_id)) with check (app.finance_raise(tc_id));
create policy rent_agr_delete on public.tc_rent_agreements for delete to authenticated using (app.finance_raise(tc_id) and status = 'draft');

-- ================================================================ security deposit ledger
create table public.tc_deposits (
  id            uuid primary key default gen_random_uuid(),
  tc_id         uuid not null references public.training_centres(id),
  amount        numeric(12,2) not null check (amount > 0),
  deposit_date  date not null default current_date,
  mode          text not null default 'NEFT' check (mode in ('NEFT','RTGS','IMPS','UPI','Cheque','Cash','Other')),
  reference     text,
  note          text,
  proof_name    text,
  proof_path    text,
  status        text not null default 'recorded' check (status in ('recorded','confirmed','rejected')),
  recorded_by   uuid default auth.uid() references public.profiles(id),
  confirmed_by  uuid references public.profiles(id),
  confirmed_at  timestamptz,
  reject_note   text,
  created_at    timestamptz not null default now()
);
create index tc_deposits_tc_idx on public.tc_deposits (tc_id);
alter table public.tc_deposits enable row level security;

create or replace function app.tc_deposits_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.status := 'recorded'; new.confirmed_by := null; new.confirmed_at := null; return new; end if;
  if new.status is distinct from old.status then
    if old.status <> 'recorded' then raise exception 'This deposit has already been decided'; end if;
    if not (app.has_role('ACCOUNTS') and app.can_access_tc(old.tc_id)) then raise exception 'Only the Accounts team can confirm or reject a deposit'; end if;
    if new.status = 'rejected' and coalesce(trim(new.reject_note), '') = '' then raise exception 'Give the reason for rejecting'; end if;
    new.confirmed_by := auth.uid(); new.confirmed_at := now();
  elsif old.status <> 'recorded' then
    raise exception 'A confirmed or rejected deposit cannot be changed';
  end if;
  return new;
end;
$$;
create trigger tc_deposits_guard_trg before insert or update on public.tc_deposits for each row execute function app.tc_deposits_guard();

create or replace function app.tc_deposits_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare c text;
begin
  select name into c from public.training_centres where id = new.tc_id;
  if tg_op = 'INSERT' then
    perform app.notify_role('ACCOUNTS', new.tc_id, 'action', 'Security deposit of Rs ' || new.amount || ' recorded for ' || c || '. Please check the receipt and confirm.');
  elsif new.status is distinct from old.status and new.recorded_by is not null then
    insert into public.notifications (user_id, kind, message)
    values (new.recorded_by, case when new.status = 'rejected' then 'action' else 'info' end,
            'Your security deposit of Rs ' || new.amount || ' for ' || c || ' was ' || new.status || case when new.status = 'rejected' then ': ' || coalesce(new.reject_note, '-') else '.' end);
  end if;
  return null;
end;
$$;
create trigger tc_deposits_notify_trg after insert or update on public.tc_deposits for each row execute function app.tc_deposits_notify();
create trigger audit_tc_deposits after insert or update or delete on public.tc_deposits for each row execute function app.audit_row();

create policy deposits_read on public.tc_deposits for select to authenticated using (app.finance_view(tc_id));
create policy deposits_insert on public.tc_deposits for insert to authenticated with check (app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(tc_id));
create policy deposits_update on public.tc_deposits for update to authenticated
  using ((app.has_any_role(array['TC_CM','ZONE_COMMANDER']) or app.has_role('ACCOUNTS')) and app.can_access_tc(tc_id))
  with check ((app.has_any_role(array['TC_CM','ZONE_COMMANDER']) or app.has_role('ACCOUNTS')) and app.can_access_tc(tc_id));
create policy deposits_delete on public.tc_deposits for delete to authenticated using (app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(tc_id) and status = 'recorded');

-- ================================================================ payment requests
create table public.tc_payment_requests (
  id                uuid primary key default gen_random_uuid(),
  code              text unique,
  tc_id             uuid not null references public.training_centres(id),
  kind              text not null check (kind in ('trainer_retainer','rent','landlord_deposit','landlord_advance')),
  agreement_id      uuid references public.trainer_agreements(id),
  rent_agreement_id uuid references public.tc_rent_agreements(id),
  rent_month        date,
  description       text,
  gross_amount      numeric(12,2) not null check (gross_amount > 0),
  tds_percent       numeric(5,2) not null default 0 check (tds_percent >= 0 and tds_percent <= 100),
  tds_amount        numeric(12,2) not null default 0,
  net_amount        numeric(12,2) not null default 0,
  payee_name        text,
  payee_pan         text,
  payee_bank_name   text,
  payee_account_no  text,
  payee_ifsc        text,
  status            text not null default 'requested' check (status in ('requested','approved','verified','paid','rejected','cancelled')),
  requested_by      uuid default auth.uid() references public.profiles(id),
  requested_at      timestamptz not null default now(),
  request_note      text,
  avp_by            uuid references public.profiles(id),
  avp_at            timestamptz,
  avp_note          text,
  accounts_by       uuid references public.profiles(id),
  accounts_at       timestamptz,
  accounts_note     text,
  paid_by           uuid references public.profiles(id),
  paid_at           timestamptz,
  paid_date         date,
  paid_mode         text,
  paid_utr          text,
  rejected_stage    text,
  reject_note       text,
  check ((kind = 'trainer_retainer') = (agreement_id is not null)),
  check ((kind <> 'trainer_retainer') = (rent_agreement_id is not null)),
  check ((kind = 'rent') = (rent_month is not null))
);
create index tc_payment_requests_tc_idx on public.tc_payment_requests (tc_id);
create index tc_payment_requests_status_idx on public.tc_payment_requests (status);
create unique index pay_req_trainer_uq on public.tc_payment_requests (agreement_id) where kind = 'trainer_retainer' and status not in ('rejected','cancelled');
create unique index pay_req_rent_uq on public.tc_payment_requests (rent_agreement_id, rent_month) where kind = 'rent' and status not in ('rejected','cancelled');
create unique index pay_req_landlord_uq on public.tc_payment_requests (rent_agreement_id, kind) where kind in ('landlord_deposit','landlord_advance') and status not in ('rejected','cancelled');
alter table public.tc_payment_requests enable row level security;

create or replace function app.tc_payment_requests_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare a public.trainer_agreements; r public.tc_rent_agreements; b public.batches; t public.trainers; stage_ok boolean;
begin
  if tg_op = 'INSERT' then
    if not app.has_any_role(array['TC_CM','ZONE_COMMANDER']) then raise exception 'Only the Centre Manager or the AVP can raise a payment request'; end if;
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
    if not (old.requested_by = auth.uid() or (app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(old.tc_id))) then raise exception 'Only the person who raised the request can cancel it'; end if;
  else
    raise exception 'This change of status is not allowed';
  end if;
  return new;
end;
$$;
create trigger tc_payment_requests_guard_trg before insert or update on public.tc_payment_requests for each row execute function app.tc_payment_requests_guard();

create or replace function app.tc_payment_requests_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  t := 'Payment request ' || new.code || ' (' || new.description || ', Rs ' || new.gross_amount || ')';
  if tg_op = 'INSERT' then
    perform app.notify_role('ZONE_COMMANDER', new.tc_id, 'action', t || ' is waiting for your approval.');
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then perform app.notify_role('ACCOUNTS', new.tc_id, 'action', t || ' is approved by the AVP. Please verify.');
    elsif new.status = 'verified' then perform app.notify_role('PAYMENT', new.tc_id, 'action', t || ' is verified by Accounts. Please make the payment and enter the UTR.');
    elsif new.status = 'paid' and new.requested_by is not null then
      insert into public.notifications (user_id, kind, message) values (new.requested_by, 'info', t || ' is paid. UTR ' || new.paid_utr || '.');
    elsif new.status = 'rejected' and new.requested_by is not null then
      insert into public.notifications (user_id, kind, message) values (new.requested_by, 'action', t || ' was rejected at the ' || new.rejected_stage || ' stage: ' || coalesce(new.reject_note, '-'));
    end if;
  end if;
  return null;
end;
$$;
create trigger tc_payment_requests_notify_trg after insert or update on public.tc_payment_requests for each row execute function app.tc_payment_requests_notify();
create trigger audit_tc_payment_requests after insert or update or delete on public.tc_payment_requests for each row execute function app.audit_row();

create policy pay_req_read on public.tc_payment_requests for select to authenticated using (app.finance_view(tc_id));
create policy pay_req_insert on public.tc_payment_requests for insert to authenticated with check (app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(tc_id));
create policy pay_req_update on public.tc_payment_requests for update to authenticated
  using (app.has_any_role(array['TC_CM','ZONE_COMMANDER','ACCOUNTS','PAYMENT']) and app.can_access_tc(tc_id))
  with check (app.has_any_role(array['TC_CM','ZONE_COMMANDER','ACCOUNTS','PAYMENT']) and app.can_access_tc(tc_id));

-- ================================================================ balance of every centre the user may see
-- deposited = confirmed deposits; paid = requests already paid (gross, TDS included); committed = requests still on their way.
create or replace function public.tc_balances()
returns table (tc_id uuid, deposited numeric, paid numeric, committed numeric)
language sql stable security definer set search_path = public as $$
  select tc.id,
    coalesce((select sum(d.amount) from public.tc_deposits d where d.tc_id = tc.id and d.status = 'confirmed'), 0),
    coalesce((select sum(r.gross_amount) from public.tc_payment_requests r where r.tc_id = tc.id and r.status = 'paid'), 0),
    coalesce((select sum(r.gross_amount) from public.tc_payment_requests r where r.tc_id = tc.id and r.status in ('requested','approved','verified')), 0)
  from public.training_centres tc
  where app.finance_view(tc.id);
$$;
grant execute on function public.tc_balances() to authenticated;

-- ================================================================ file store for agreements, deposit proofs
insert into storage.buckets (id, name, public) values ('finance-docs', 'finance-docs', false) on conflict (id) do nothing;
create policy finance_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'finance-docs' and app.finance_view(app.tc_id_from_path(name)));
create policy finance_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'finance-docs' and app.has_any_role(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(app.tc_id_from_path(name)));
create policy finance_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'finance-docs' and app.has_any_role(array['TC_CM','ZONE_COMMANDER']) and app.can_access_tc(app.tc_id_from_path(name)));
