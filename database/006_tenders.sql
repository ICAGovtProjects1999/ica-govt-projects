-- 006_tenders.sql
-- Why: Phase 2 starts the lifecycle with stage 1-3 (tender identified, go/no-bid decision,
-- bid submitted). The BD team enters tenders, the AVP (Zone Commander) takes the go / no-bid
-- decision and submits the bid, the AVP requests tender fee / EMD / PBG from Accounts, and
-- Accounts uploads the proof. A bid cannot be marked submitted while a request is still open.
-- Design doc: section 3 (stages 1 to 3) and the tender fee / EMD / PBG request paragraph.

-- ------------------------------------------------------------------ tenders
create table public.tenders (
  id             uuid primary key default gen_random_uuid(),
  tender_ref     text not null,                 -- the tender ID on the portal
  title          text not null,
  department     text not null,
  state_id       uuid references public.states(id),   -- null = pan-India / multi-state
  scheme_id      uuid references public.schemes(id),
  published_date date,
  last_date      date,
  extended_date  date,
  submission_time text,
  project_value  numeric(16,2) check (project_value is null or project_value >= 0),
  emd_amount     numeric(14,2) check (emd_amount is null or emd_amount >= 0),
  tender_fee     numeric(14,2) check (tender_fee is null or tender_fee >= 0),
  pbg_percent    numeric(5,2)  check (pbg_percent is null or (pbg_percent >= 0 and pbg_percent <= 100)),
  pbg_amount     numeric(14,2) check (pbg_amount is null or pbg_amount >= 0),
  payment_mode   text,                          -- mode of payment for fee / EMD
  submission_mode text check (submission_mode in ('online','offline')),
  payment_terms  text,
  corrigendum    text,
  source_url     text,
  notes          text,
  assigned_to    uuid references public.profiles(id),  -- the AVP who decides
  status         text not null default 'identified'
                 check (status in ('identified','go','no_go','submitted','won','lost','cancelled')),
  decision_note  text,
  decided_by     uuid references public.profiles(id),
  decided_at     timestamptz,
  submitted_at   timestamptz,
  outcome_note   text,
  entered_by     uuid not null default auth.uid() references public.profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint tender_ref_unique unique (tender_ref, department)
);
create index tenders_status_idx on public.tenders (status);
create index tenders_state_idx  on public.tenders (state_id);
create index tenders_last_date_idx on public.tenders (last_date);

-- Tender fee / EMD / PBG requests: the AVP requests, Accounts makes the entry, then the Payment
-- team makes the payment and records the transaction with the proof documents.
create table public.tender_payment_requests (
  id           uuid primary key default gen_random_uuid(),
  tender_id    uuid not null references public.tenders(id) on delete restrict,
  kind         text not null check (kind in ('tender_fee','emd','pbg')),
  amount       numeric(14,2) not null check (amount > 0),
  needed_by    date,
  instrument   text,                            -- online, DD, bank guarantee, etc.
  payee_name   text,                            -- DD / BG payable to
  payee_department text,                        -- department the payment is for
  payment_link text,                            -- link for an online payment
  request_note text,
  status       text not null default 'requested' check (status in ('requested','entered','paid','not_required')),
  entry_ref    text,                            -- Accounts' entry / voucher number
  entered_on   date,
  entered_by   uuid references public.profiles(id),
  account_note text,
  paid_on      date,
  reference_no text,                            -- UTR / DD / BG number from the Payment team
  proof_path   text,                            -- file in the tender-docs bucket
  payment_note text,
  paid_by      uuid references public.profiles(id),
  requested_by uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint one_request_per_kind unique (tender_id, kind)
);

create table public.tender_documents (
  id           uuid primary key default gen_random_uuid(),
  tender_id    uuid not null references public.tenders(id) on delete restrict,
  doc_type     text not null check (doc_type in ('tender_notice','corrigendum','bid_document','other')),
  file_name    text not null,
  storage_path text not null,
  uploaded_by  uuid not null default auth.uid() references public.profiles(id),
  uploaded_at  timestamptz not null default now()
);
create index tender_documents_tender_idx on public.tender_documents (tender_id);

alter table public.tenders enable row level security;
alter table public.tender_payment_requests enable row level security;
alter table public.tender_documents enable row level security;

-- ------------------------------------------------------------- visibility
-- BD, HO Admin, Accounts, Payment and Management see every tender (Payment read-only). An AVP sees tenders assigned to
-- them, tenders in the states of their zone, and pan-India tenders. Audit does not see tenders.
create or replace function app.can_see_tender(p_tender uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_any_role(array['HO_ADMIN','BD','ACCOUNTS','MANAGEMENT','PAYMENT'])
      or (app.has_role('ZONE_COMMANDER') and exists (
            select 1 from public.tenders t
            where t.id = p_tender
              and (t.assigned_to = auth.uid() or t.state_id is null or app.in_state_scope(t.state_id))
         ));
$$;

-- BD and HO Admin pick the AVP from this list (profiles are not readable by BD).
create or replace function public.list_avps()
returns table (id uuid, full_name text)
language sql stable security definer
set search_path = public
as $$
  select distinct p.id, p.full_name
  from public.profiles p
  join public.user_scopes us on us.user_id = p.id and us.role_code = 'ZONE_COMMANDER'
  where p.is_active and app.has_any_role(array['HO_ADMIN','BD','ZONE_COMMANDER'])
  order by p.full_name;
$$;
revoke all on function public.list_avps() from public;
grant execute on function public.list_avps() to authenticated;

-- ---------------------------------------------------------------- policies
create policy tenders_read on public.tenders
  for select to authenticated using (app.can_see_tender(id));

create policy tenders_insert on public.tenders
  for insert to authenticated
  with check (app.has_role('BD') and status = 'identified');

-- Row-level: who may touch the row. Column-level rules are in tenders_guard below.
create policy tenders_update on public.tenders
  for update to authenticated
  using (app.has_any_role(array['HO_ADMIN','BD']) or (app.has_role('ZONE_COMMANDER') and app.can_see_tender(id)))
  with check (app.has_any_role(array['HO_ADMIN','BD']) or (app.has_role('ZONE_COMMANDER') and app.can_see_tender(id)));

create policy tpr_read on public.tender_payment_requests
  for select to authenticated using (app.can_see_tender(tender_id));

create policy tpr_insert on public.tender_payment_requests
  for insert to authenticated
  with check (
    status = 'requested'
    and (app.is_admin() or (app.has_role('ZONE_COMMANDER') and app.can_see_tender(tender_id)))
  );

create policy tpr_update on public.tender_payment_requests
  for update to authenticated
  using (app.has_any_role(array['HO_ADMIN','ACCOUNTS','PAYMENT']))
  with check (app.has_any_role(array['HO_ADMIN','ACCOUNTS','PAYMENT']));

create policy tdoc_read on public.tender_documents
  for select to authenticated using (app.can_see_tender(tender_id));

create policy tdoc_insert on public.tender_documents
  for insert to authenticated
  with check (
    app.can_see_tender(tender_id)
    and app.has_any_role(array['HO_ADMIN','BD','ZONE_COMMANDER','ACCOUNTS','PAYMENT'])
  );

-- ------------------------------------------------------------------ guards
-- Tender columns and status moves:
--  * Only the BD team fills and edits the tender details (HO Admin and the AVP do not).
--    HO Admin and the AVP change only the decision, status and outcome columns.
--  * go / no_go: AVP or HO Admin, and the decision can be changed any time until the bid is
--    submitted. A change to no_go is refused once Accounts or the Payment team have acted on a
--    fee / EMD / PBG request. submitted: AVP or HO Admin, and no request may still be open.
--    won / lost: BD, AVP or HO Admin. cancelled: BD, AVP or HO Admin.
--  * A won, lost or cancelled tender is read-only except for HO Admin's status correction.
create or replace function app.tenders_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := app.is_admin();
  v_bd    boolean := app.has_role('BD');
  v_avp   boolean := app.has_role('ZONE_COMMANDER');
  v_decision_cols text[] := array['status','decision_note','decided_by','decided_at','submitted_at','outcome_note','assigned_to','updated_at'];
begin
  if old.status in ('won','lost','cancelled') and not v_admin then
    raise exception 'Tender is closed (%), only HO Admin can change it', old.status;
  end if;

  -- Only BD edits the tender details.
  if not v_bd then
    if (to_jsonb(new) - v_decision_cols) is distinct from (to_jsonb(old) - v_decision_cols) then
      raise exception 'Only the BD team edits tender details';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('go','no_go') then
      if old.status not in ('identified','go','no_go') then
        raise exception 'The decision cannot be changed after the bid is submitted';
      end if;
      if not (v_admin or v_avp) then raise exception 'Only the AVP takes the go / no-bid decision'; end if;
      if new.status = 'no_go' and exists (
           select 1 from public.tender_payment_requests r
           where r.tender_id = new.id and r.status in ('entered','paid')) then
        raise exception 'Accounts or the Payment team has already acted on a request, so this tender cannot be changed to no bid';
      end if;
      new.decided_by := auth.uid();
      new.decided_at := now();
    elsif new.status = 'submitted' then
      if old.status <> 'go' then raise exception 'Only a tender marked go can be submitted'; end if;
      if not (v_admin or v_avp) then raise exception 'Only the AVP submits the bid'; end if;
      if exists (select 1 from public.tender_payment_requests r where r.tender_id = new.id and r.status in ('requested','entered')) then
        raise exception 'Bid cannot be submitted while a tender fee, EMD or PBG request is still open';
      end if;
      new.submitted_at := now();
    elsif new.status in ('won','lost') then
      if old.status <> 'submitted' then raise exception 'Only a submitted bid can be won or lost'; end if;
      if not (v_admin or v_bd or v_avp) then raise exception 'Not allowed'; end if;
    elsif new.status = 'cancelled' then
      if not (v_admin or v_bd or v_avp) then raise exception 'Not allowed'; end if;
    else
      if not v_admin then raise exception 'Invalid status change'; end if;
    end if;
  elsif new.decision_note is distinct from old.decision_note and old.status in ('go','no_go') then
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;
  return new;
end;
$$;
create trigger tenders_guard_trg before update on public.tenders
  for each row execute function app.tenders_guard();

-- Request steps: Accounts moves requested -> entered (with its entry reference) or not_required;
-- the Payment team moves entered -> paid (with date, UTR / DD / BG number and proof). Nobody but
-- HO Admin can change what the AVP asked for or skip a step.
create or replace function app.tpr_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := app.is_admin();
begin
  if (new.tender_id, new.kind, new.amount, new.requested_by) is distinct from (old.tender_id, old.kind, old.amount, old.requested_by)
     and not v_admin then
    raise exception 'Only the AVP request can set what is asked for';
  end if;

  if new.status is not distinct from old.status then
    if not v_admin then raise exception 'Change the status to record a step'; end if;
    return new;
  end if;

  if old.status = 'requested' and new.status in ('entered','not_required') then
    if not (v_admin or app.has_role('ACCOUNTS')) then raise exception 'Only Accounts makes the entry'; end if;
    if new.status = 'entered' then
      if coalesce(new.entry_ref,'') = '' then raise exception 'Accounts entry reference is required'; end if;
      new.entered_on := coalesce(new.entered_on, current_date);
    end if;
    new.entered_by := auth.uid();
  elsif old.status = 'entered' and new.status = 'paid' then
    if not (v_admin or app.has_role('PAYMENT')) then raise exception 'Only the Payment team makes the payment'; end if;
    if new.paid_on is null or coalesce(new.reference_no,'') = '' or coalesce(new.proof_path,'') = '' then
      raise exception 'Date paid, reference number and proof document are required';
    end if;
    new.paid_by := auth.uid();
  elsif not v_admin then
    raise exception 'Invalid step: % to %', old.status, new.status;
  end if;
  return new;
end;
$$;
create trigger tpr_guard_trg before update on public.tender_payment_requests
  for each row execute function app.tpr_guard();

create trigger tenders_touch before update on public.tenders for each row execute function app.touch_updated_at();
create trigger tpr_touch     before update on public.tender_payment_requests for each row execute function app.touch_updated_at();

create trigger audit_tenders                 after insert or update or delete on public.tenders                 for each row execute function app.audit_row();
create trigger audit_tender_payment_requests after insert or update or delete on public.tender_payment_requests for each row execute function app.audit_row();
create trigger audit_tender_documents        after insert or update or delete on public.tender_documents        for each row execute function app.audit_row();
