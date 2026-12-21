-- 013_billing.sql
-- Why: payment tranches become one bill per batch milestone. When the training centre records a milestone date for a
-- batch (batch start, certification, handholding submission ...), the tranche's due date is that date + the days set on
-- the project. Training and residential tranches that fall on the same milestone and days are ONE bill with two parts.
-- When a bill falls due the AVP is flagged and approves it, which sends it to Accounts with the department's billing
-- details. Accounts only makes the entry in the accounting software (entry reference, date, GST applicable or not): the
-- system then generates the invoice itself (number, supplier = the project's ICA entity, department, training and
-- residential lines, GST). The AVP submits it to the department and Accounts records the receipt.
-- Design doc: section 3 (billing) and section 7 (flags).

create table public.batch_invoices (
  id               uuid primary key default gen_random_uuid(),
  batch_id         uuid not null references public.batches(id) on delete cascade,
  project_id       uuid not null references public.projects(id),
  bill_key         text not null,            -- milestone | days after it: the tranches sharing it form one bill
  bill_no          integer not null,         -- 1, 2, 3 ... in tranche order, shown as Tranche 1, 2, 3
  tranche_name     text not null,            -- e.g. 'Tranche 1 + Residential 1'
  milestone        text,
  offset_days      integer not null default 0,
  -- the two parts of the bill, snapshotted from the project tranches
  training_percent    numeric(6,2) not null default 0,
  training_amount     numeric(16,2) not null default 0,
  residential_percent numeric(6,2) not null default 0,
  residential_amount  numeric(16,2),        -- null when a residential rate is missing for the centre's location
  amount           numeric(16,2),            -- taxable value = training + residential
  event_date       date,                     -- the date of the milestone for this batch, once the centre records it
  due_date         date,                     -- event_date + offset_days
  status           text not null default 'pending'
                   check (status in ('pending','sent_to_accounts','invoiced','submitted','received')),
  due_notified_at  timestamptz,
  -- step 1: the AVP approves and sends to Accounts with the department's details
  approved_by      uuid references public.profiles(id),
  approved_at      timestamptz,
  bill_dept_name   text,
  bill_account_no  text,
  bill_pan         text,
  bill_tan         text,
  bill_gst         text,
  send_note        text,
  -- step 2: Accounts makes the entry in the accounting software; the system generates the invoice
  entry_ref        text,
  entry_date       date,
  gst_applicable   boolean,
  gst_rate         numeric(5,2),
  taxable_value    numeric(16,2),
  cgst             numeric(16,2),
  sgst             numeric(16,2),
  igst             numeric(16,2),
  total_amount     numeric(16,2),
  invoice_no       text,
  invoice_date     date,
  supplier         jsonb,                    -- the ICA entity's name, address, PAN, GST and bank details at the time
  invoiced_by      uuid references public.profiles(id),
  invoiced_at      timestamptz,
  -- step 3: the AVP submits it to the department
  submitted_on     date,
  submitted_by     uuid references public.profiles(id),
  -- step 4: Accounts records the receipt
  received_on      date,
  received_amount  numeric(16,2),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (batch_id, bill_key)
);
-- Invoice numbers run per ICA entity and financial year: ICAES/2026-27/00001
create table public.invoice_counters (
  tp_id uuid not null references public.training_partners(id),
  fy    text not null,
  last_no integer not null default 0,
  primary key (tp_id, fy)
);
alter table public.invoice_counters enable row level security;
create or replace function app.next_invoice_no(p_tp uuid, p_date date)
returns text language plpgsql security definer set search_path = public as $$
declare v_fy text; v_n integer; v_code text;
begin
  v_fy := case when extract(month from p_date) >= 4 then extract(year from p_date)::int || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
               else (extract(year from p_date)::int - 1) || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0') end;
  insert into public.invoice_counters (tp_id, fy, last_no) values (p_tp, v_fy, 1)
    on conflict (tp_id, fy) do update set last_no = public.invoice_counters.last_no + 1 returning last_no into v_n;
  select coalesce(nullif(short_code, ''), upper(left(regexp_replace(name, '[^A-Za-z]', '', 'g'), 5))) into v_code from public.training_partners where id = p_tp;
  return v_code || '/' || v_fy || '/' || lpad(v_n::text, 5, '0');
end;
$$;
create index batch_invoices_project_idx on public.batch_invoices (project_id);
create index batch_invoices_status_idx on public.batch_invoices (status, due_date);
alter table public.batch_invoices enable row level security;

alter table public.notifications add column if not exists invoice_id uuid references public.batch_invoices(id) on delete cascade;

-- ------------------------------------------------------------ notifications
-- The AVP of the batch's zone.
create or replace function app.notify_billing_owners(p_invoice uuid, p_kind text, p_message text, p_except uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, invoice_id, project_id, kind, message)
  select distinct us.user_id, p_invoice, bi.project_id, p_kind, p_message
  from public.batch_invoices bi
  join public.batches b on b.id = bi.batch_id
  join public.training_centres tc on tc.id = b.tc_id
  join public.states s on s.id = tc.state_id
  join public.user_scopes us on us.role_code = 'ZONE_COMMANDER' and us.scope_type = 'zone' and us.scope_id = s.zone_id
  join public.profiles p on p.id = us.user_id and p.is_active
  where bi.id = p_invoice and us.user_id is distinct from p_except;
$$;
create or replace function app.notify_billing_roles(p_roles text[], p_invoice uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, invoice_id, project_id, kind, message)
  select distinct us.user_id, p_invoice, bi.project_id, p_kind, p_message
  from public.batch_invoices bi
  join public.user_scopes us on us.role_code = any (p_roles)
  join public.profiles p on p.id = us.user_id and p.is_active
  where bi.id = p_invoice;
$$;

create or replace function app.invoice_label(p_invoice uuid)
returns text language sql stable security definer set search_path = public as $$
  select b.code || ' / ' || bi.tranche_name || ' (Rs ' || coalesce(bi.amount::text, '-') || ') of ' || p.code
  from public.batch_invoices bi join public.batches b on b.id = bi.batch_id join public.projects p on p.id = bi.project_id
  where bi.id = p_invoice;
$$;

-- Flags an invoice that has fallen due, once. Runs after every batch change and daily (see the end of this file).
create or replace function app.billing_due_scan()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select id from public.batch_invoices
           where status = 'pending' and due_date is not null and due_date <= current_date and due_notified_at is null and amount is not null loop
    perform app.notify_billing_owners(r.id, 'billing_due', 'Billing due: ' || app.invoice_label(r.id) || '. Please approve and send it to Accounts.');
    update public.batch_invoices set due_notified_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- --------------------------------------------- schedule from the batch's dates
-- Creates the invoice rows of a batch from the project's tranches, and keeps amounts and dates of the ones still
-- pending in step with the batch. Rows that have moved on (sent to Accounts and later) are never changed.
create or replace function app.refresh_batch_invoices(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.batches%rowtype; p public.projects%rowtype; jr public.project_job_roles%rowtype; tc public.training_centres%rowtype;
  v_days integer; v_rate numeric; v_train numeric; v_res numeric; g record; v_event date; v_rp numeric; v_name text; v_ramt numeric; v_n integer := 0;
begin
  perform set_config('app.system', '1', true);
  select * into b from public.batches where id = p_batch;
  select * into p from public.projects where id = b.project_id;
  select * into jr from public.project_job_roles where id = b.job_role_id;
  select * into tc from public.training_centres where id = b.tc_id;
  v_train := b.candidates * jr.cost_per_candidate;
  v_days := case when jr.total_hours > 0 then ceil(jr.total_hours / p.hours_per_day)::integer + jr.holiday_days else 0 end;
  select rate_per_day into v_rate from public.project_residential_rates r
    where r.project_id = b.project_id and lower(btrim(r.location)) = lower(btrim(coalesce(tc.location, ''))) limit 1;
  v_res := case when v_rate is null then null else b.residential_candidates * v_days * v_rate end;

  -- one bill per (milestone, days after it): training and residential tranches that share them are billed together
  for g in
    select pt.milestone, pt.offset_days,
           coalesce(sum(pt.percent) filter (where pt.component = 'training'), 0) as tpct,
           coalesce(sum(pt.percent) filter (where pt.component = 'residential'), 0) as rpct,
           string_agg(pt.name, ' + ' order by pt.component desc, pt.seq) filter (where pt.component = 'training') as tnames,
           string_agg(pt.name, ' + ' order by pt.seq) filter (where pt.component = 'residential') as rnames,
           min(pt.seq) as first_seq
    from public.project_tranches pt where pt.project_id = b.project_id
    group by pt.milestone, pt.offset_days order by min(pt.seq), pt.offset_days
  loop
    v_n := v_n + 1;
    v_rp := case when b.residential_candidates = 0 then 0 else g.rpct end;
    v_name := concat_ws(' + ', g.tnames, case when v_rp > 0 then g.rnames end);
    if g.tpct = 0 and v_rp = 0 then
      delete from public.batch_invoices where batch_id = b.id and bill_key = coalesce(g.milestone, '') || '|' || g.offset_days and status = 'pending';
      continue;
    end if;
    v_ramt := case when v_rp = 0 then 0 when v_res is null then null else round(v_res * v_rp / 100, 2) end;
    v_event := case g.milestone
      when 'Batch start date' then b.start_date
      when 'Batch end date' then b.end_date
      when 'Certification date' then b.certification_date
      when 'Placement submission date' then b.placement_submission_date
      when 'Handholding submission date' then b.handholding_submission_date
      else null end;
    insert into public.batch_invoices (batch_id, project_id, bill_key, bill_no, tranche_name, milestone, offset_days,
             training_percent, training_amount, residential_percent, residential_amount, amount, event_date, due_date)
    values (b.id, b.project_id, coalesce(g.milestone, '') || '|' || g.offset_days, v_n, v_name, g.milestone, g.offset_days,
            g.tpct, round(v_train * g.tpct / 100, 2), v_rp, v_ramt,
            case when v_ramt is null then null else round(v_train * g.tpct / 100, 2) + v_ramt end,
            v_event, v_event + g.offset_days)
    on conflict (batch_id, bill_key) do update
      set bill_no = excluded.bill_no, tranche_name = excluded.tranche_name, training_percent = excluded.training_percent,
          training_amount = excluded.training_amount, residential_percent = excluded.residential_percent,
          residential_amount = excluded.residential_amount, amount = excluded.amount,
          event_date = excluded.event_date, due_date = excluded.due_date, milestone = excluded.milestone, offset_days = excluded.offset_days,
          updated_at = now()
      where public.batch_invoices.status = 'pending';
  end loop;
  perform app.billing_due_scan();
  perform set_config('app.system', '', true);
end;
$$;

create or replace function app.batches_billing_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform app.refresh_batch_invoices(new.id);
  return null;
end;
$$;
create trigger batches_billing after insert or update on public.batches
  for each row execute function app.batches_billing_trg();

-- --------------------------------------------------------------- the steps
create or replace function app.batch_invoices_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p public.projects%rowtype; e public.training_partners%rowtype; v_owner boolean; v_tax numeric; v_half numeric; v_intra boolean;
  v_steps text[] := array['status','approved_by','approved_at','bill_dept_name','bill_account_no','bill_pan','bill_tan','bill_gst','send_note',
    'entry_ref','entry_date','gst_applicable','gst_rate','taxable_value','cgst','sgst','igst','total_amount','invoice_no','invoice_date','supplier',
    'invoiced_by','invoiced_at','submitted_on','submitted_by','received_on','received_amount','updated_at'];
begin
  if current_setting('app.system', true) = '1' then return new; end if;
  if (to_jsonb(new) - v_steps) is distinct from (to_jsonb(old) - v_steps) then
    raise exception 'Only the billing steps can be changed on an invoice';
  end if;
  new.updated_at := now();
  if new.status is not distinct from old.status then return new; end if;
  select * into p from public.projects where id = new.project_id;
  v_owner := app.has_role('ZONE_COMMANDER');

  if old.status = 'pending' and new.status = 'sent_to_accounts' then
    if not v_owner then raise exception 'Only the AVP can approve a billing'; end if;
    if old.due_date is null or old.due_date > current_date then raise exception 'This billing is not due yet'; end if;
    if old.amount is null then raise exception 'The amount is not known: the residential rate for this centre location is missing in the project'; end if;
    if coalesce(p.billing_dept_name,'') = '' or coalesce(p.billing_account_no,'') = '' or coalesce(p.billing_pan,'') = ''
       or coalesce(p.billing_tan,'') = '' or coalesce(p.billing_gst,'') = '' then
      raise exception 'Fill the department name, account number, PAN, TAN and GST in the project billing details first';
    end if;
    select * into e from public.training_partners where id = p.tp_id;
    if e.id is null then raise exception 'The project has no training partner (ICA entity) to issue the invoice'; end if;
    if coalesce(e.legal_name, e.name, '') = '' or coalesce(e.address,'') = '' or coalesce(e.pan,'') = ''
       or coalesce(e.bank_account_no,'') = '' or coalesce(e.bank_ifsc,'') = '' or coalesce(e.bank_name,'') = '' then
      raise exception 'The training partner details are incomplete (name, address, PAN, bank name, account number and IFSC are needed on the invoice)';
    end if;
    new.approved_by := auth.uid(); new.approved_at := now();
    new.bill_dept_name := p.billing_dept_name; new.bill_account_no := p.billing_account_no;
    new.bill_pan := p.billing_pan; new.bill_tan := p.billing_tan; new.bill_gst := p.billing_gst;
  elsif old.status = 'sent_to_accounts' and new.status = 'invoiced' then
    if not app.has_role('ACCOUNTS') then raise exception 'Only Accounts makes the entry'; end if;
    if coalesce(new.entry_ref,'') = '' or new.entry_date is null or new.gst_applicable is null then
      raise exception 'Accounting entry reference, entry date and whether GST applies are required';
    end if;
    select * into e from public.training_partners where id = p.tp_id;
    if new.gst_applicable then
      if coalesce(e.gst,'') = '' then raise exception 'GST is applicable but the training partner has no GST number'; end if;
      new.gst_rate := coalesce(new.gst_rate, 18);
    else
      new.gst_rate := 0;
    end if;
    v_tax := old.amount;
    v_intra := left(coalesce(e.gst,''), 2) = left(coalesce(old.bill_gst,''), 2);
    v_half := round(v_tax * new.gst_rate / 200, 2);
    new.taxable_value := v_tax;
    new.cgst := case when new.gst_applicable and v_intra then v_half else 0 end;
    new.sgst := case when new.gst_applicable and v_intra then v_half else 0 end;
    new.igst := case when new.gst_applicable and not v_intra then round(v_tax * new.gst_rate / 100, 2) else 0 end;
    new.total_amount := v_tax + new.cgst + new.sgst + new.igst;
    new.invoice_no := app.next_invoice_no(p.tp_id, current_date);
    new.invoice_date := current_date;
    new.supplier := jsonb_build_object('name', coalesce(e.legal_name, e.name), 'address', e.address, 'city', e.city, 'state', e.state_name, 'pincode', e.pincode,
      'pan', e.pan, 'gst', e.gst, 'cin', e.cin, 'email', e.email, 'phone', e.phone, 'signatory', e.authorised_signatory,
      'bank_account_holder', coalesce(e.bank_account_holder, coalesce(e.legal_name, e.name)), 'bank_name', e.bank_name, 'bank_branch', e.bank_branch,
      'bank_account_no', e.bank_account_no, 'bank_ifsc', e.bank_ifsc);
    new.invoiced_by := auth.uid(); new.invoiced_at := now();
  elsif old.status = 'invoiced' and new.status = 'submitted' then
    if not v_owner then raise exception 'Only the AVP submits the invoice to the department'; end if;
    if new.submitted_on is null then raise exception 'Give the date the invoice was submitted'; end if;
    new.submitted_by := auth.uid();
  elsif old.status = 'submitted' and new.status = 'received' then
    if not app.has_role('ACCOUNTS') then raise exception 'Only Accounts records the receipt'; end if;
    if new.received_on is null or new.received_amount is null then raise exception 'Receipt date and amount are required'; end if;
  else
    raise exception 'Invalid billing step: % to %', old.status, new.status;
  end if;
  return new;
end;
$$;
create trigger batch_invoices_guard_trg before update on public.batch_invoices
  for each row execute function app.batch_invoices_guard();

create or replace function app.batch_invoices_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text := app.invoice_label(new.id);
begin
  if new.status is distinct from old.status then
    if new.status = 'sent_to_accounts' then
      perform app.notify_billing_roles(array['ACCOUNTS'], new.id, 'accounts_action', 'Please make the accounting entry so the invoice can be generated: ' || v_label || '. Department: ' || coalesce(new.bill_dept_name, '-') || '.');
      perform app.notify_billing_owners(new.id, 'info', 'Sent to Accounts: ' || v_label || '.', new.approved_by);
    elsif new.status = 'invoiced' then
      perform app.notify_billing_owners(new.id, 'action', 'Invoice ' || new.invoice_no || ' is ready: ' || v_label || '. Please submit it to the department.');
    elsif new.status = 'submitted' then
      perform app.notify_billing_roles(array['ACCOUNTS'], new.id, 'info', 'Invoice submitted to the department: ' || v_label || '. Please record the receipt when the payment arrives.');
    elsif new.status = 'received' then
      perform app.notify_billing_owners(new.id, 'info', 'Payment received: ' || v_label || '.');
    end if;
  end if;
  return null;
end;
$$;
create trigger batch_invoices_notify_trg after update on public.batch_invoices
  for each row execute function app.batch_invoices_notify();

-- ------------------------------------------------------------------ policies
create policy batch_invoices_read on public.batch_invoices
  for select to authenticated
  using (app.has_any_role(array['ZONE_COMMANDER','ACCOUNTS','MANAGEMENT','HO_ADMIN'])
         and exists (select 1 from public.batches b where b.id = batch_id and app.can_access_tc(b.tc_id)));
create policy batch_invoices_update on public.batch_invoices
  for update to authenticated
  using (app.has_any_role(array['ZONE_COMMANDER','ACCOUNTS'])
         and exists (select 1 from public.batches b where b.id = batch_id and app.can_access_tc(b.tc_id)))
  with check (true);
-- No insert or delete policy: the rows are created and kept in step by the functions above.

create trigger audit_batch_invoices after insert or update or delete on public.batch_invoices for each row execute function app.audit_row();

-- A daily run is needed so that a billing flags on its due date even when nobody edits the batch that day.
-- On Supabase enable pg_cron and run:  select cron.schedule('billing-due-scan', '30 2 * * *', 'select app.billing_due_scan()');
