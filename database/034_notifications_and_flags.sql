-- 034_notifications_and_flags.sql
-- Why: every time work moves from one person to another the next person must be told (notification), and when the
-- work stays untouched for 2 days it is flagged in red (flag), and after 4 days the Head and the AVP are told too
-- (escalation). 009 to 033 already tell people at many steps. This file fills the remaining checkpoints:
--   tender   : BD edits / uploads a document -> AVP; AVP uploads -> BD; closing date near; paid / cancelled
--   project  : created -> Head; approved -> AVP of the project zone(s); end date near
--   centre   : created -> Head, AVP, Accounts; mapped to project / documents uploaded; no CM or Admin login yet
--   trainer  : registered -> CM and Admin; verified -> Admin; transfer -> AVP; TOT expiring
--   batch    : created -> CM; trainer put on batch; dates changed; live; starts tomorrow; completed
--   ops      : attendance / photos not filled; all assessed; all certified; sheets uploaded; assessment / certification pending
--   finance  : agreement, rent agreement, deposit, payment request steps; rent not raised; invoice steps; receipt overdue
-- A notification now carries a link, so one click in the bell opens the exact page.
-- Daily scan: app.flag_scan() (also run from the app at most once an hour through public.run_flag_scan()).
-- Rules for days: first flag after 2 days, escalation after 4 days (change in app.flag_due defaults).

alter table public.notifications add column if not exists link text;

-- every flag or reminder is written once; this table remembers what was already raised
create table if not exists public.flag_log (
  flag_key  text primary key,
  raised_at timestamptz not null default now()
);
alter table public.flag_log enable row level security;
-- no policy: only the security definer functions below use it

-- ---------------------------------------------------------------- link for older notifications
create or replace function app.notifications_autolink()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid;
begin
  if new.link is not null then return new; end if;
  if new.invoice_id is not null then new.link := '/billing/' || new.invoice_id;
  elsif new.tender_id is not null then new.link := '/tenders/' || new.tender_id;
  elsif new.project_id is not null then new.link := '/projects/' || new.project_id;
  elsif new.message ilike 'Your trainer profile%' then new.link := '/my-profile';
  elsif new.message ~ '^Trainer profile (\S+)' then
    select id into v_id from public.trainers where code = substring(new.message from '^Trainer profile (\S+)');
    new.link := case when v_id is null then '/trainers' else '/trainers/' || v_id end;
  elsif new.message ilike 'Trainer %move to%' then new.link := '/trainers';
  elsif new.message ~ 'Batch (\S+)' then
    v_code := rtrim(substring(new.message from 'Batch (\S+)'), ':,.');
    select id into v_id from public.batches where code = v_code;
    new.link := case when v_id is null then '/batches' else '/batches/' || v_id end;
  elsif new.message ~* '(payment request|retainership agreement|security deposit|rent agreement|retainer)' then new.link := '/payments';
  end if;
  return new;
end;
$$;
drop trigger if exists notifications_autolink_trg on public.notifications;
create trigger notifications_autolink_trg before insert on public.notifications for each row execute function app.notifications_autolink();

-- ---------------------------------------------------------------- senders
create or replace function app.n_user(p_user uuid, p_kind text, p_msg text, p_link text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, message, link)
  select p_user, p_kind, p_msg, p_link
  where p_user is not null and exists (select 1 from public.profiles where id = p_user and is_active);
$$;

-- everybody who holds one of the roles for the centre (centre, TP, state, zone or global scope)
create or replace function app.n_tc(p_roles text[], p_tc uuid, p_kind text, p_msg text, p_link text default null, p_except uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, message, link)
  select distinct us.user_id, p_kind, p_msg, p_link
  from public.user_scopes us
  join public.profiles p on p.id = us.user_id and p.is_active
  join public.training_centres tc on tc.id = p_tc
  left join public.states s on s.id = tc.state_id
  where us.role_code = any (p_roles) and us.user_id is distinct from p_except and (
       us.scope_type = 'global'
    or (us.scope_type = 'tc' and us.scope_id = tc.id)
    or (us.scope_type = 'tp' and us.scope_id = tc.tp_id)
    or (us.scope_type = 'state' and us.scope_id = tc.state_id)
    or (us.scope_type = 'zone' and us.scope_id = s.zone_id));
$$;

-- everybody who holds one of the roles, whatever the centre (Head, Accounts, Payment, BD)
create or replace function app.n_global(p_roles text[], p_kind text, p_msg text, p_link text default null, p_except uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, message, link)
  select distinct us.user_id, p_kind, p_msg, p_link
  from public.user_scopes us join public.profiles p on p.id = us.user_id and p.is_active
  where us.role_code = any (p_roles) and us.user_id is distinct from p_except;
$$;

create or replace function app.n_trainer(p_trainer uuid, p_kind text, p_msg text, p_link text default null)
returns void language sql security definer set search_path = public as $$
  select app.n_user(t.user_id, p_kind, p_msg, p_link) from public.trainers t where t.id = p_trainer;
$$;

-- AVPs of the zones of the project's states (pan-India zone when the project has no state)
create or replace function app.n_project_avps(p_project uuid, p_kind text, p_msg text, p_except uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, project_id, kind, message, link)
  select distinct us.user_id, p_project, p_kind, p_msg, '/projects/' || p_project
  from public.user_scopes us join public.profiles p on p.id = us.user_id and p.is_active
  where us.role_code = 'ZONE_COMMANDER' and us.scope_type = 'zone' and us.user_id is distinct from p_except
    and (us.scope_id in (select s.zone_id from public.project_states ps join public.states s on s.id = ps.state_id where ps.project_id = p_project)
         or (not exists (select 1 from public.project_states ps where ps.project_id = p_project)
             and us.scope_id in (select id from public.zones where handles_pan_india)));
$$;

-- AVP of the centre and the Head together: used when a step stays untouched
create or replace function app.escalate_tc(p_tc uuid, p_msg text, p_link text)
returns void language sql security definer set search_path = public as $$
  select app.n_tc(array['ZONE_COMMANDER'], p_tc, 'flag', p_msg, p_link);
  select app.n_global(array['HO_ADMIN'], 'flag', p_msg, p_link);
$$;

create or replace function app.tc_label(p_tc uuid)
returns text language sql stable security definer set search_path = public as $$
  select code || ' - ' || name from public.training_centres where id = p_tc;
$$;

-- ---------------------------------------------------------------- flag bookkeeping
-- true the first time the key is seen
create or replace function app.flag_once(p_key text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.flag_log (flag_key) values (p_key) on conflict do nothing;
  return found;
end;
$$;

-- 1 = raise the first flag, 2 = escalate, 0 = nothing to do (p_since = when the step started waiting)
create or replace function app.flag_due(p_key text, p_since timestamptz, p_first numeric default 2, p_esc numeric default 4)
returns integer language plpgsql security definer set search_path = public as $$
declare age numeric := extract(epoch from (now() - p_since)) / 86400;
begin
  if age >= p_first and not exists (select 1 from public.flag_log where flag_key = p_key) then
    insert into public.flag_log (flag_key) values (p_key); return 1;
  elsif age >= p_esc and not exists (select 1 from public.flag_log where flag_key = p_key || ':esc')
        and exists (select 1 from public.flag_log where flag_key = p_key and raised_at < now() - interval '20 hours') then
    insert into public.flag_log (flag_key) values (p_key || ':esc'); return 2;
  end if;
  return 0;
end;
$$;

-- ================================================================ TENDERS
create or replace function app.tenders_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text := new.tender_ref || ' - ' || new.title;
begin
  if (new.last_date, new.extended_date, new.corrigendum, new.emd_amount, new.tender_fee, new.pbg_percent, new.project_value)
     is distinct from (old.last_date, old.extended_date, old.corrigendum, old.emd_amount, old.tender_fee, old.pbg_percent, old.project_value) then
    perform app.notify_avps(new.id, 'info', 'Tender details changed (dates, fees or corrigendum): ' || v_label || '.');
    perform app.n_user(new.entered_by, 'info', 'Tender details changed (dates, fees or corrigendum): ' || v_label || '.', '/tenders/' || new.id);
  end if;
  if new.status is distinct from old.status and new.status = 'cancelled' then
    perform app.notify_avps(new.id, 'info', 'Tender cancelled: ' || v_label || '.');
    perform app.n_user(new.entered_by, 'info', 'Tender cancelled: ' || v_label || '.', '/tenders/' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists tenders_notify2_trg on public.tenders;
create trigger tenders_notify2_trg after update on public.tenders for each row execute function app.tenders_notify2();

-- a document uploaded by the person who entered the tender goes to the AVP; any other upload goes to that person
create or replace function app.tender_documents_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.tenders;
begin
  select * into t from public.tenders where id = new.tender_id;
  if new.uploaded_by is not distinct from t.entered_by then
    perform app.notify_avps(t.id, 'info', 'New document (' || coalesce(new.doc_name, new.file_name) || ') uploaded for tender ' || t.tender_ref || ' - ' || t.title || '.');
  else
    perform app.n_user(t.entered_by, 'info', 'New document (' || coalesce(new.doc_name, new.file_name) || ') uploaded for tender ' || t.tender_ref || ' - ' || t.title || '.', '/tenders/' || t.id);
  end if;
  return new;
end;
$$;
drop trigger if exists tender_documents_notify_trg on public.tender_documents;
create trigger tender_documents_notify_trg after insert on public.tender_documents for each row execute function app.tender_documents_notify();

-- fee / EMD / PBG paid: the BD who entered the tender knows too
create or replace function app.tender_requests_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.tenders;
begin
  if new.status is distinct from old.status and new.status in ('entered','paid') then
    select * into t from public.tenders where id = new.tender_id;
    perform app.n_user(t.entered_by, 'info', case new.kind when 'tender_fee' then 'Tender fee' when 'emd' then 'EMD' else 'PBG' end
      || ' for tender ' || t.tender_ref || ' - ' || t.title || ' is ' || case when new.status = 'paid' then 'paid.' else 'entered by Accounts and now waits for the Payment team.' end, '/tenders/' || t.id);
  end if;
  return new;
end;
$$;
drop trigger if exists tender_requests_notify2_trg on public.tender_payment_requests;
create trigger tender_requests_notify2_trg after update on public.tender_payment_requests for each row execute function app.tender_requests_notify2();

-- ================================================================ PROJECTS
create or replace function app.projects_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text := new.code || ' - ' || new.name;
begin
  if tg_op = 'INSERT' then
    perform app.n_global(array['HO_ADMIN'], 'info', 'A new project is being created: ' || v_label || '. You will be asked to approve it when it is submitted.', '/projects/' || new.id, new.created_by);
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status in ('active','closed') and old.status = 'pending_approval' then
      perform app.n_project_avps(new.id, 'action', 'Project approved by the Head: ' || v_label || '. Centres can now be mapped and batches created.', new.created_by);
    elsif new.status = 'closed' then
      perform app.n_project_avps(new.id, 'info', 'Project closed: ' || v_label || '.');
    elsif new.status = 'revising' then
      perform app.n_project_avps(new.id, 'info', 'Project ' || v_label || ' is on hold for changes. Training continues.', new.created_by);
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists projects_notify2_trg on public.projects;
create trigger projects_notify2_trg after insert or update on public.projects for each row execute function app.projects_notify2();

-- ================================================================ CENTRES
create or replace function app.centres_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare l text := app.tc_label(new.id);
begin
  perform app.n_global(array['HO_ADMIN'], 'info', 'New training centre created: ' || l || '.', '/centres/' || new.id, auth.uid());
  perform app.n_tc(array['ZONE_COMMANDER'], new.id, 'info', 'New training centre created in your zone: ' || l || '. Create the Centre Manager and Admin/MIS logins.', '/centres/' || new.id, auth.uid());
  perform app.n_global(array['ACCOUNTS'], 'info', 'New training centre created: ' || l || '. Rent and deposit entries can follow.', '/centres/' || new.id);
  return new;
end;
$$;
drop trigger if exists centres_notify_trg on public.training_centres;
create trigger centres_notify_trg after insert on public.training_centres for each row execute function app.centres_notify();

create or replace function app.tc_projects_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare pr text;
begin
  select code || ' - ' || name into pr from public.projects where id = new.project_id;
  perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], new.tc_id, 'info', 'Your centre ' || app.tc_label(new.tc_id) || ' is mapped to project ' || pr || '. Batches can be created for it.', '/centres/' || new.tc_id);
  return new;
end;
$$;
drop trigger if exists tc_projects_notify_trg on public.tc_projects;
create trigger tc_projects_notify_trg after insert on public.tc_projects for each row execute function app.tc_projects_notify();

create or replace function app.tc_documents_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Document (' || coalesce(new.doc_name, new.file_name) || ') uploaded for centre ' || app.tc_label(new.tc_id) || '.', '/centres/' || new.tc_id, new.uploaded_by);
  return new;
end;
$$;
drop trigger if exists tc_documents_notify_trg on public.tc_documents;
create trigger tc_documents_notify_trg after insert on public.tc_documents for each row execute function app.tc_documents_notify();

-- ================================================================ TRAINERS
create or replace function app.trainers_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], new.tc_id, 'info', 'New trainer registered: ' || new.full_name || ' (' || new.code || '). The profile will come to the Centre Manager for verification once submitted.', '/trainers/' || new.id);
  elsif new.status is distinct from old.status then
    if new.status = 'verified' then
      perform app.n_tc(array['TC_ADMIN_MIS'], new.tc_id, 'info', 'Trainer ' || new.full_name || ' (' || new.code || ') is verified and can be put on a batch.', '/trainers/' || new.id);
    elsif new.status = 'returned' then
      perform app.n_tc(array['TC_ADMIN_MIS'], new.tc_id, 'info', 'Trainer profile ' || new.code || ' - ' || new.full_name || ' was returned to the trainer for correction.', '/trainers/' || new.id);
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trainers_notify2_trg on public.trainers;
create trigger trainers_notify2_trg after insert or update on public.trainers for each row execute function app.trainers_notify2();

-- the AVP decides a move together with the Centre Manager: tell the AVP of the centre the trainer wants to join too
create or replace function app.trainer_transfers_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.trainers;
begin
  select * into t from public.trainers where id = new.trainer_id;
  if tg_op = 'INSERT' then
    perform app.n_tc(array['ZONE_COMMANDER'], new.from_tc_id, 'action', 'Trainer ' || t.full_name || ' (' || t.code || ') asks to move from ' || app.tc_label(new.from_tc_id) || ' to ' || app.tc_label(new.to_tc_id) || '. Please decide.', '/trainers/' || t.id);
    perform app.n_tc(array['TC_CM'], new.to_tc_id, 'info', 'Trainer ' || t.full_name || ' (' || t.code || ') has asked to join your centre.', '/trainers/' || t.id);
  elsif new.status is distinct from old.status and new.status = 'approved' then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], new.to_tc_id, 'info', 'Trainer ' || t.full_name || ' (' || t.code || ') has moved to your centre.', '/trainers/' || t.id);
  end if;
  return new;
end;
$$;
drop trigger if exists trainer_transfers_notify2_trg on public.trainer_transfers;
create trigger trainer_transfers_notify2_trg after insert or update on public.trainer_transfers for each row execute function app.trainer_transfers_notify2();

-- ================================================================ BATCHES
create or replace function app.batches_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare l text := '/batches/' || new.id;
begin
  if tg_op = 'INSERT' then
    perform app.n_tc(array['TC_CM'], new.tc_id, 'info', 'Batch ' || new.code || ' is created for your centre (' || to_char(new.start_date, 'DD Mon YYYY') || ' to ' || to_char(new.end_date, 'DD Mon YYYY') || ', ' || new.candidates || ' candidates). Candidates will be enrolled and the batch will come to you for approval.', l);
    if new.trainer_id is not null then
      perform app.n_trainer(new.trainer_id, 'action', 'You are put on batch ' || new.code || ' from ' || to_char(new.start_date, 'DD Mon YYYY') || ' to ' || to_char(new.end_date, 'DD Mon YYYY') || '.', l);
    end if;
    return new;
  end if;
  if new.trainer_id is distinct from old.trainer_id then
    if new.trainer_id is not null then
      perform app.n_trainer(new.trainer_id, 'action', 'You are put on batch ' || new.code || ' from ' || to_char(new.start_date, 'DD Mon YYYY') || ' to ' || to_char(new.end_date, 'DD Mon YYYY') || '.', l);
    end if;
    if old.trainer_id is not null then
      perform app.n_trainer(old.trainer_id, 'info', 'You are removed from batch ' || new.code || '.', l);
    end if;
    perform app.n_tc(array['TC_CM'], new.tc_id, 'info', 'Trainer of batch ' || new.code || ' is changed. Check the retainership agreement of the new trainer.', l);
  end if;
  if (new.start_date, new.end_date) is distinct from (old.start_date, old.end_date) then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], new.tc_id, 'info', 'Dates of batch ' || new.code || ' changed to ' || to_char(new.start_date, 'DD Mon YYYY') || ' - ' || to_char(new.end_date, 'DD Mon YYYY') || '.', l);
    perform app.n_trainer(new.trainer_id, 'info', 'Dates of batch ' || new.code || ' changed to ' || to_char(new.start_date, 'DD Mon YYYY') || ' - ' || to_char(new.end_date, 'DD Mon YYYY') || '.', l);
  end if;
  if new.on_hold is distinct from old.on_hold then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER'], new.tc_id, 'info', 'Batch ' || new.code || case when new.on_hold then ' is put on hold.' else ' is taken off hold.' end, l);
    perform app.n_trainer(new.trainer_id, 'info', 'Batch ' || new.code || case when new.on_hold then ' is put on hold.' else ' is taken off hold.' end, l);
  end if;
  if new.batch_stage is distinct from old.batch_stage and new.batch_stage = 'live' then
    perform app.n_trainer(new.trainer_id, 'info', 'Batch ' || new.code || ' is approved and live. Fill attendance and photos every day from ' || to_char(new.start_date, 'DD Mon YYYY') || '.', '/attendance/' || new.id);
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Batch ' || new.code || ' of ' || app.tc_label(new.tc_id) || ' is approved by the Centre Manager and live.', l);
  end if;
  return new;
end;
$$;
drop trigger if exists batches_notify2_trg on public.batches;
create trigger batches_notify2_trg after insert or update on public.batches for each row execute function app.batches_notify2();

-- ================================================================ ATTENDANCE / ASSESSMENT / CERTIFICATION
create or replace function app.progress_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches; open_a integer; open_c integer; total integer;
begin
  if tg_op = 'UPDATE' and new.assessed = old.assessed and new.certified = old.certified then return new; end if;
  select * into b from public.batches where id = new.batch_id;
  select count(*), count(*) filter (where not coalesce(p.assessed, false)), count(*) filter (where not coalesce(p.certified, false))
    into total, open_a, open_c
  from public.batch_candidates bc left join public.candidate_progress p on p.batch_id = bc.batch_id and p.candidate_id = bc.candidate_id
  where bc.batch_id = new.batch_id;
  if total > 0 and open_a = 0 and app.flag_once('b-assessed:' || new.batch_id) then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER'], b.tc_id, 'info', 'Batch ' || b.code || ': all ' || total || ' candidates are assessed. Certification can follow.', '/certificates/' || b.id);
  end if;
  if total > 0 and open_c = 0 and app.flag_once('b-certified:' || new.batch_id) then
    perform app.n_tc(array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER'], b.tc_id, 'info', 'Batch ' || b.code || ': all ' || total || ' candidates are certified. The certification billing milestone is reached.', '/batches/' || b.id);
    perform app.n_global(array['ACCOUNTS'], 'info', 'Batch ' || b.code || ': all candidates are certified. The invoice of the certification milestone will come to you after the AVP approves it.', '/batches/' || b.id);
  end if;
  return new;
end;
$$;
drop trigger if exists progress_notify_trg on public.candidate_progress;
create trigger progress_notify_trg after insert or update on public.candidate_progress for each row execute function app.progress_notify();

create or replace function app.sheets_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = new.batch_id;
  perform app.n_tc(array['TC_CM','ZONE_COMMANDER'], b.tc_id, 'info', 'Batch ' || b.code || ': ' || replace(new.kind, '_', ' ') || ' sheet uploaded (' || new.file_name || ').', '/batches/' || b.id, new.uploaded_by);
  return new;
end;
$$;
drop trigger if exists sheets_notify_trg on public.batch_sheets;
create trigger sheets_notify_trg after insert on public.batch_sheets for each row execute function app.sheets_notify();

-- ================================================================ FINANCE
create or replace function app.rent_agreements_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare l text := app.tc_label(new.tc_id);
begin
  if tg_op = 'INSERT' then
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Rent agreement ' || coalesce(new.code, '') || ' is drafted for ' || l || ' (rent Rs ' || new.monthly_rent || ' a month). Sign and upload it when ready.', '/payments', new.created_by);
  elsif new.status is distinct from old.status then
    if new.status = 'signed' then
      perform app.n_tc(array['ZONE_COMMANDER','TC_CM'], new.tc_id, 'info', 'Rent agreement ' || new.code || ' of ' || l || ' is signed. Rent requests can now be raised every month.', '/payments');
      perform app.n_global(array['ACCOUNTS'], 'info', 'Rent agreement ' || new.code || ' of ' || l || ' is signed: rent Rs ' || new.monthly_rent || ', security deposit Rs ' || new.security_deposit || ', advance Rs ' || new.advance_rent || '. Payment requests will follow.', '/payments');
    elsif new.status = 'terminated' then
      perform app.n_tc(array['ZONE_COMMANDER','TC_CM'], new.tc_id, 'info', 'Rent agreement ' || new.code || ' of ' || l || ' is closed.', '/payments');
      perform app.n_global(array['ACCOUNTS'], 'info', 'Rent agreement ' || new.code || ' of ' || l || ' is closed. No more rent will be raised.', '/payments');
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists rent_agreements_notify_trg on public.tc_rent_agreements;
create trigger rent_agreements_notify_trg after insert or update on public.tc_rent_agreements for each row execute function app.rent_agreements_notify();

create or replace function app.deposits_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Security deposit of Rs ' || new.amount || ' is recorded for ' || app.tc_label(new.tc_id) || '. Accounts will confirm the receipt.', '/payments', new.recorded_by);
  elsif new.status is distinct from old.status and new.status = 'confirmed' then
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Security deposit of Rs ' || new.amount || ' of ' || app.tc_label(new.tc_id) || ' is confirmed by Accounts.', '/payments');
  end if;
  return new;
end;
$$;
drop trigger if exists deposits_notify2_trg on public.tc_deposits;
create trigger deposits_notify2_trg after insert or update on public.tc_deposits for each row execute function app.deposits_notify2();

create or replace function app.payment_requests_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status = 'paid' then
    t := 'Payment request ' || new.code || ' (' || new.description || ', Rs ' || new.gross_amount || ')';
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', t || ' is paid. UTR ' || coalesce(new.paid_utr, '-') || '.', '/payments');
    perform app.n_global(array['ACCOUNTS'], 'info', t || ' is paid. UTR ' || coalesce(new.paid_utr, '-') || '. Please close the entry in the books.', '/payments');
  end if;
  return new;
end;
$$;
drop trigger if exists payment_requests_notify2_trg on public.tc_payment_requests;
create trigger payment_requests_notify2_trg after insert or update on public.tc_payment_requests for each row execute function app.payment_requests_notify2();

create or replace function app.agreements_notify2()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status = 'signed' then
    select * into b from public.batches where id = new.batch_id;
    perform app.n_tc(array['ZONE_COMMANDER'], new.tc_id, 'info', 'Retainership agreement ' || new.code || ' (batch ' || b.code || ') is signed and uploaded. Retainer payment requests can be raised.', '/payments');
  end if;
  return new;
end;
$$;
drop trigger if exists agreements_notify2_trg on public.trainer_agreements;
create trigger agreements_notify2_trg after update on public.trainer_agreements for each row execute function app.agreements_notify2();

-- ================================================================ THE DAILY SCAN (flags)
create or replace function app.flag_scan()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record; n integer := 0; d integer; today date := app.today_ist(); y date := app.today_ist() - 1; m date := date_trunc('month', app.today_ist())::date;
  msg text; has_att boolean; miss text;
begin
  perform app.billing_due_scan();

  -- ---------- tenders
  for r in select t.id, t.tender_ref || ' - ' || t.title as lbl, t.created_at from public.tenders t where t.status = 'identified' loop
    d := app.flag_due('t-dec:' || r.id, r.created_at);
    if d = 1 then perform app.notify_avps(r.id, 'flag', 'FLAG: tender ' || r.lbl || ' has been waiting for your go / no-bid decision for 2 days.'); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: tender ' || r.lbl || ' still has no go / no-bid decision after 4 days.', '/tenders/' || r.id); n := n + 1; end if;
  end loop;
  for r in select t.id, t.tender_ref || ' - ' || t.title as lbl, t.entered_by, coalesce(t.extended_date, t.last_date) as ld
           from public.tenders t where t.status in ('identified','go') and coalesce(t.extended_date, t.last_date) is not null
            and coalesce(t.extended_date, t.last_date) between today and today + 3 loop
    if app.flag_once('t-close:' || r.id || ':' || r.ld) then
      msg := 'FLAG: the last date of tender ' || r.lbl || ' is ' || to_char(r.ld, 'DD Mon YYYY') || ' (' || (r.ld - today) || ' days left).';
      perform app.notify_avps(r.id, 'flag', msg); perform app.n_user(r.entered_by, 'flag', msg, '/tenders/' || r.id); n := n + 1;
    end if;
  end loop;
  for r in select t.id, t.tender_ref || ' - ' || t.title as lbl, t.entered_by, coalesce(t.extended_date, t.last_date) as ld
           from public.tenders t where t.status in ('identified','go') and coalesce(t.extended_date, t.last_date) < today loop
    if app.flag_once('t-over:' || r.id || ':' || r.ld) then
      msg := 'FLAG: the last date of tender ' || r.lbl || ' (' || to_char(r.ld, 'DD Mon YYYY') || ') is over and the bid is not submitted. Update the status or the date.';
      perform app.notify_avps(r.id, 'flag', msg); perform app.n_user(r.entered_by, 'flag', msg, '/tenders/' || r.id); n := n + 1;
    end if;
  end loop;
  for r in select t.id, t.tender_ref || ' - ' || t.title as lbl, t.updated_at from public.tenders t
           where t.status = 'won' and not exists (select 1 from public.projects p where p.tender_id = t.id) loop
    d := app.flag_due('t-proj:' || r.id, r.updated_at);
    if d = 1 then perform app.notify_avps(r.id, 'flag', 'FLAG: tender ' || r.lbl || ' is won but no project is created yet.'); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: tender ' || r.lbl || ' is won and still has no project after 4 days.', '/tenders/' || r.id); n := n + 1; end if;
  end loop;
  for r in select q.id, q.tender_id, q.kind, q.status, q.updated_at, t.tender_ref || ' - ' || t.title as lbl from public.tender_payment_requests q join public.tenders t on t.id = q.tender_id
           where q.status in ('requested','entered') loop
    d := app.flag_due('tpr:' || r.id || ':' || r.status, r.updated_at);
    msg := (case r.kind when 'tender_fee' then 'Tender fee' when 'emd' then 'EMD' else 'PBG' end) || ' request of tender ' || r.lbl || ' is waiting for ' || case when r.status = 'requested' then 'the Accounts entry' else 'the payment' end;
    if d = 1 then perform app.n_global(array[case when r.status = 'requested' then 'ACCOUNTS' else 'PAYMENT' end], 'flag', 'FLAG: ' || msg || ' for 2 days.', '/tenders/' || r.tender_id); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: ' || msg || ' for 4 days.', '/tenders/' || r.tender_id); n := n + 1; end if;
  end loop;

  -- ---------- projects
  for r in select p.id, p.code || ' - ' || p.name as lbl, coalesce(p.submitted_at, p.updated_at) as since from public.projects p where p.status = 'pending_approval' loop
    if app.flag_due('p-appr:' || r.id || ':' || to_char(r.since, 'YYYYMMDDHH24MI'), r.since, 2, 99999) = 1 then
      perform app.n_global(array['HO_ADMIN'], 'flag', 'FLAG: project ' || r.lbl || ' has been waiting for your approval for 2 days.', '/projects/' || r.id); n := n + 1;
    end if;
  end loop;
  for r in select p.id, p.code || ' - ' || p.name as lbl, p.end_date from public.projects p where p.status = 'active' and p.end_date between today and today + 30 loop
    if app.flag_once('p-end:' || r.id || ':' || r.end_date) then
      perform app.n_project_avps(r.id, 'flag', 'FLAG: project ' || r.lbl || ' ends on ' || to_char(r.end_date, 'DD Mon YYYY') || '. Plan the last batches, billing and closure.'); n := n + 1;
    end if;
  end loop;

  -- ---------- centres
  for r in select tc.id, app.tc_label(tc.id) as lbl, tc.created_at from public.training_centres tc where tc.is_active
           and not exists (select 1 from public.user_scopes us where us.role_code = 'TC_CM' and us.scope_type = 'tc' and us.scope_id = tc.id) loop
    d := app.flag_due('c-nocm:' || r.id, r.created_at);
    if d = 1 then perform app.n_tc(array['ZONE_COMMANDER'], r.id, 'flag', 'FLAG: centre ' || r.lbl || ' has no Centre Manager login yet.', '/centres/' || r.id); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: centre ' || r.lbl || ' still has no Centre Manager login after 4 days.', '/centres/' || r.id); n := n + 1; end if;
  end loop;
  for r in select tc.id, app.tc_label(tc.id) as lbl, tc.created_at from public.training_centres tc where tc.is_active
           and not exists (select 1 from public.user_scopes us where us.role_code = 'TC_ADMIN_MIS' and us.scope_type = 'tc' and us.scope_id = tc.id) loop
    d := app.flag_due('c-nomis:' || r.id, r.created_at);
    if d = 1 then perform app.n_tc(array['ZONE_COMMANDER'], r.id, 'flag', 'FLAG: centre ' || r.lbl || ' has no Admin/MIS login yet. Candidates and batches cannot be entered without it.', '/centres/' || r.id); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: centre ' || r.lbl || ' still has no Admin/MIS login after 4 days.', '/centres/' || r.id); n := n + 1; end if;
  end loop;
  for r in select tc.id, app.tc_label(tc.id) as lbl, tc.created_at from public.training_centres tc where tc.is_active and (tc.latitude is null or tc.longitude is null) loop
    if app.flag_due('c-geo:' || r.id, r.created_at) = 1 then
      perform app.n_tc(array['ZONE_COMMANDER','TC_CM'], r.id, 'flag', 'FLAG: centre ' || r.lbl || ' has no latitude / longitude. Add it so that photo locations can be checked.', '/centres/' || r.id); n := n + 1;
    end if;
  end loop;

  -- ---------- trainers
  for r in select t.id, t.tc_id, t.code || ' - ' || t.full_name as lbl, t.submitted_at from public.trainers t where t.status = 'submitted' and t.submitted_at is not null loop
    d := app.flag_due('tr-ver:' || r.id || ':' || to_char(r.submitted_at, 'YYYYMMDDHH24MI'), r.submitted_at);
    if d = 1 then perform app.n_tc(array['TC_CM'], r.tc_id, 'flag', 'FLAG: trainer profile ' || r.lbl || ' has been waiting for your verification for 2 days.', '/trainers/' || r.id); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: trainer profile ' || r.lbl || ' is still not verified after 4 days.', '/trainers/' || r.id); n := n + 1; end if;
  end loop;
  for r in select t.id, t.tc_id, t.user_id, t.code || ' - ' || t.full_name as lbl, t.tot_expiry_date from public.trainers t
           where t.status = 'verified' and t.tot_expiry_date between today and today + 30 loop
    if app.flag_once('tr-tot:' || r.id || ':' || r.tot_expiry_date) then
      msg := 'FLAG: the ToT certificate of trainer ' || r.lbl || ' expires on ' || to_char(r.tot_expiry_date, 'DD Mon YYYY') || '.';
      perform app.n_tc(array['TC_CM'], r.tc_id, 'flag', msg, '/trainers/' || r.id); perform app.n_user(r.user_id, 'flag', msg, '/my-profile'); n := n + 1;
    end if;
  end loop;
  for r in select x.id, x.from_tc_id, x.trainer_id, x.requested_at, t.code || ' - ' || t.full_name as lbl from public.trainer_transfers x join public.trainers t on t.id = x.trainer_id where x.status = 'pending' loop
    d := app.flag_due('tr-mv:' || r.id, r.requested_at);
    if d = 1 then perform app.n_tc(array['TC_CM','ZONE_COMMANDER'], r.from_tc_id, 'flag', 'FLAG: the centre change request of trainer ' || r.lbl || ' is waiting for a decision for 2 days.', '/trainers/' || r.trainer_id); n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: the centre change request of trainer ' || r.lbl || ' is undecided after 4 days.', '/trainers/' || r.trainer_id); n := n + 1; end if;
  end loop;

  -- ---------- batches
  for r in select b.id, b.tc_id, b.code, b.submitted_at from public.batches b where b.batch_stage = 'submitted' and b.submitted_at is not null loop
    d := app.flag_due('b-appr:' || r.id || ':' || to_char(r.submitted_at, 'YYYYMMDDHH24MI'), r.submitted_at);
    if d = 1 then perform app.n_tc(array['TC_CM'], r.tc_id, 'flag', 'FLAG: batch ' || r.code || ' has been waiting for your approval for 2 days.', '/batches/' || r.id); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: batch ' || r.code || ' is still not approved after 4 days.', '/batches/' || r.id); n := n + 1; end if;
  end loop;
  for r in select b.id, b.tc_id, b.code, b.start_date from public.batches b where b.batch_stage = 'enrolment' and b.start_date between today and today + 3 loop
    if app.flag_once('b-enrol:' || r.id) then
      perform app.n_tc(array['TC_ADMIN_MIS','TC_CM'], r.tc_id, 'flag', 'FLAG: batch ' || r.code || ' starts on ' || to_char(r.start_date, 'DD Mon YYYY') || ' but enrolment is not submitted for approval.', '/batches/' || r.id); n := n + 1;
    end if;
  end loop;
  for r in select b.id, b.tc_id, b.code, b.trainer_id from public.batches b where b.batch_stage = 'live' and b.start_date = today + 1 loop
    if app.flag_once('b-start:' || r.id) then
      perform app.n_trainer(r.trainer_id, 'info', 'Batch ' || r.code || ' starts tomorrow. Be ready with the attendance and the live photos.', '/attendance/' || r.id);
      perform app.n_tc(array['TC_CM'], r.tc_id, 'info', 'Batch ' || r.code || ' starts tomorrow.', '/batches/' || r.id); n := n + 1;
    end if;
  end loop;
  for r in select b.id, b.tc_id, b.code, b.trainer_id from public.batches b where b.batch_stage = 'live' and b.end_date < today and b.end_date >= today - 60 loop
    if app.flag_once('b-done:' || r.id) then
      perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], r.tc_id, 'action', 'Batch ' || r.code || ' is completed. Assessment can now be recorded.', '/assessments/' || r.id);
      perform app.n_trainer(r.trainer_id, 'action', 'Batch ' || r.code || ' is completed. Mark the assessed candidates and upload the assessment sheet.', '/assessments/' || r.id);
      perform app.n_tc(array['ZONE_COMMANDER'], r.tc_id, 'info', 'Batch ' || r.code || ' of ' || app.tc_label(r.tc_id) || ' is completed.', '/batches/' || r.id); n := n + 1;
    end if;
  end loop;

  -- attendance and photos of yesterday (running days only)
  for r in select b.id, b.tc_id, b.code, b.trainer_id from public.batches b
           where b.batch_stage = 'live' and not b.on_hold and b.start_date <= y and b.end_date >= y loop
    select exists (select 1 from public.candidate_attendance a where a.batch_id = r.id and a.att_date = y) into has_att;
    miss := null;
    if not has_att then miss := 'attendance is not marked';
    else
      select string_agg(k, ', ') into miss from (values ('entry'),('exit')) v(k)
       where not exists (select 1 from public.batch_day_media x where x.batch_id = r.id and x.att_date = y and x.kind = v.k);
      if miss is not null then miss := 'photos are missing (' || miss || ')'; end if;
    end if;
    if miss is not null and app.flag_once('att:' || r.id || ':' || y) then
      msg := 'FLAG: batch ' || r.code || ' on ' || to_char(y, 'DD Mon YYYY') || ': ' || miss || '.';
      perform app.n_trainer(r.trainer_id, 'flag', msg || ' Ask the Centre Manager to open the day.', '/attendance/' || r.id);
      perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], r.tc_id, 'flag', msg, '/attendance/' || r.id); n := n + 1;
    end if;
  end loop;

  -- assessment and certification pending after the batch ended
  for r in select b.id, b.tc_id, b.code, (b.end_date + 1)::timestamp as since from public.batches b
           where b.batch_stage = 'live' and b.end_date < today
             and exists (select 1 from public.batch_candidates bc where bc.batch_id = b.id)
             and exists (select 1 from public.batch_candidates bc left join public.candidate_progress p on p.batch_id = bc.batch_id and p.candidate_id = bc.candidate_id
                         where bc.batch_id = b.id and not coalesce(p.assessed, false)) loop
    d := app.flag_due('b-assess:' || r.id, r.since);
    if d = 1 then perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], r.tc_id, 'flag', 'FLAG: batch ' || r.code || ' is completed but the assessment is still pending for some candidates.', '/assessments/' || r.id); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: assessment of batch ' || r.code || ' is still pending 4 days after completion.', '/assessments/' || r.id); n := n + 1; end if;
  end loop;
  for r in select b.id, b.tc_id, b.code,
                  (select max(p.assessed_at) from public.candidate_progress p where p.batch_id = b.id) as since from public.batches b
           where b.batch_stage = 'live' and b.end_date < today
             and exists (select 1 from public.batch_candidates bc where bc.batch_id = b.id)
             and not exists (select 1 from public.batch_candidates bc left join public.candidate_progress p on p.batch_id = bc.batch_id and p.candidate_id = bc.candidate_id
                             where bc.batch_id = b.id and not coalesce(p.assessed, false))
             and exists (select 1 from public.batch_candidates bc left join public.candidate_progress p on p.batch_id = bc.batch_id and p.candidate_id = bc.candidate_id
                         where bc.batch_id = b.id and not coalesce(p.certified, false)) loop
    d := app.flag_due('b-cert:' || r.id, coalesce(r.since, now()));
    if d = 1 then perform app.n_tc(array['TC_CM','TC_ADMIN_MIS'], r.tc_id, 'flag', 'FLAG: batch ' || r.code || ' is assessed but the certification is still pending for some candidates.', '/certificates/' || r.id); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: certification of batch ' || r.code || ' is still pending 4 days after assessment.', '/certificates/' || r.id); n := n + 1; end if;
  end loop;

  -- ---------- payment chain (each step waits for one role)
  for r in select q.id, q.tc_id, q.code, q.description, q.gross_amount, q.status,
                  case q.status when 'requested' then q.requested_at when 'approved' then coalesce(q.avp_at, q.requested_at) else coalesce(q.accounts_at, q.avp_at, q.requested_at) end as since
           from public.tc_payment_requests q where q.status in ('requested','approved','verified') loop
    d := app.flag_due('pr:' || r.id || ':' || r.status, r.since);
    msg := 'payment request ' || r.code || ' (' || r.description || ', Rs ' || r.gross_amount || ') is waiting for ' ||
           case r.status when 'requested' then 'the AVP approval' when 'approved' then 'the Accounts verification' else 'the payment and UTR' end;
    if d = 1 then
      if r.status = 'requested' then perform app.n_tc(array['ZONE_COMMANDER'], r.tc_id, 'flag', 'FLAG: ' || msg || ' for 2 days.', '/payments');
      else perform app.n_global(array[case r.status when 'approved' then 'ACCOUNTS' else 'PAYMENT' end], 'flag', 'FLAG: ' || msg || ' for 2 days.', '/payments'); end if;
      n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: ' || msg || ' for 4 days.', '/payments'); n := n + 1; end if;
  end loop;
  for r in select x.id, x.tc_id, x.amount, x.created_at from public.tc_deposits x where x.status = 'recorded' loop
    d := app.flag_due('dep:' || r.id, r.created_at);
    if d = 1 then perform app.n_global(array['ACCOUNTS'], 'flag', 'FLAG: security deposit of Rs ' || r.amount || ' of ' || app.tc_label(r.tc_id) || ' is waiting for your confirmation for 2 days.', '/payments'); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: security deposit of Rs ' || r.amount || ' of ' || app.tc_label(r.tc_id) || ' is still not confirmed after 4 days.', '/payments'); n := n + 1; end if;
  end loop;
  for r in select a.id, a.tc_id, a.code, a.status, a.amount,
                  case a.status when 'submitted' then coalesce(a.submitted_at, a.created_at) when 'approved' then coalesce(a.approved_at, a.created_at) else a.created_at end as since
           from public.trainer_agreements a where a.status in ('draft','submitted','approved') and (a.status <> 'draft' or a.amount is null) loop
    d := app.flag_due('agr:' || r.id || ':' || r.status, r.since);
    msg := 'retainership agreement ' || r.code || ' is waiting for ' || case r.status when 'draft' then 'the retainer amount' when 'submitted' then 'the AVP approval' else 'the signed copy' end;
    if d = 1 then perform app.n_tc(array[case r.status when 'submitted' then 'ZONE_COMMANDER' else 'TC_CM' end], r.tc_id, 'flag', 'FLAG: ' || msg || ' for 2 days.', '/payments'); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: ' || msg || ' for 4 days.', '/payments'); n := n + 1; end if;
  end loop;
  -- rent: raise the request every month after the due day
  for r in select ra.id, ra.tc_id, ra.code, (m + (ra.rent_due_day - 1))::timestamp as since from public.tc_rent_agreements ra
           where ra.status = 'signed' and ra.start_date <= today and ra.end_date >= m and today >= m + (ra.rent_due_day - 1)
             and not exists (select 1 from public.tc_payment_requests q where q.rent_agreement_id = ra.id and q.kind = 'rent' and q.rent_month = m and q.status not in ('rejected','cancelled')) loop
    d := app.flag_due('rent:' || r.id || ':' || m, r.since, 0, 3);
    if d = 1 then perform app.n_tc(array['TC_CM'], r.tc_id, 'flag', 'FLAG: rent of ' || to_char(m, 'Mon YYYY') || ' for ' || app.tc_label(r.tc_id) || ' (' || r.code || ') is due. Raise the payment request.', '/payments'); n := n + 1;
    elsif d = 2 then perform app.escalate_tc(r.tc_id, 'ESCALATION: rent of ' || to_char(m, 'Mon YYYY') || ' for ' || app.tc_label(r.tc_id) || ' is still not raised.', '/payments'); n := n + 1; end if;
  end loop;
  for r in select ra.id, ra.tc_id, ra.code, ra.end_date from public.tc_rent_agreements ra where ra.status = 'signed' and ra.end_date between today and today + 60 loop
    if app.flag_once('rent-end:' || r.id || ':' || r.end_date) then
      perform app.n_tc(array['ZONE_COMMANDER','TC_CM'], r.tc_id, 'flag', 'FLAG: rent agreement ' || r.code || ' of ' || app.tc_label(r.tc_id) || ' ends on ' || to_char(r.end_date, 'DD Mon YYYY') || '. Renew it.', '/payments'); n := n + 1;
    end if;
  end loop;

  -- ---------- invoices
  for r in select bi.id, app.invoice_label(bi.id) as lbl, bi.status,
                  case bi.status when 'sent_to_accounts' then bi.approved_at when 'invoiced' then coalesce(bi.invoiced_at, bi.approved_at) else coalesce(bi.submitted_on::timestamp, bi.invoiced_at) end as since
           from public.batch_invoices bi where bi.status in ('sent_to_accounts','invoiced','submitted') and bi.approved_at is not null loop
    if r.status = 'submitted' then d := app.flag_due('inv:' || r.id || ':' || r.status, coalesce(r.since, now()), 30, 45); else d := app.flag_due('inv:' || r.id || ':' || r.status, coalesce(r.since, now())); end if;
    msg := case r.status when 'sent_to_accounts' then 'is waiting for the Accounts entry' when 'invoiced' then 'is generated but not yet submitted to the department' else 'is submitted and the payment is not received' end;
    if d = 1 then
      if r.status = 'sent_to_accounts' then perform app.notify_billing_roles(array['ACCOUNTS'], r.id, 'flag', 'FLAG: invoice ' || r.lbl || ' ' || msg || ' for 2 days.');
      elsif r.status = 'invoiced' then perform app.notify_billing_owners(r.id, 'flag', 'FLAG: invoice ' || r.lbl || ' ' || msg || ' for 2 days.');
      else perform app.notify_billing_roles(array['ACCOUNTS'], r.id, 'flag', 'FLAG: invoice ' || r.lbl || ' ' || msg || ' for 30 days. Follow up with the department.');
           perform app.notify_billing_owners(r.id, 'flag', 'FLAG: invoice ' || r.lbl || ' ' || msg || ' for 30 days. Follow up with the department.'); end if;
      n := n + 1;
    elsif d = 2 then perform app.n_global(array['HO_ADMIN'], 'flag', 'ESCALATION: invoice ' || r.lbl || ' ' || msg || ' for ' || case when r.status = 'submitted' then '45' else '4' end || ' days.', '/billing/' || r.id); n := n + 1; end if;
  end loop;

  return n;
end;
$$;

-- called by the app when someone signs in; runs the scan at most once an hour, so the flags work even without a scheduler
create or replace function public.run_flag_scan()
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 0; end if;
  if not app.flag_once('scan:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24')) then return 0; end if;
  return app.flag_scan();
end;
$$;
revoke all on function public.run_flag_scan() from public;
grant execute on function public.run_flag_scan() to authenticated;

-- Optional (faster, runs even when nobody signs in): on Supabase enable pg_cron and run
--   select cron.schedule('flag-scan', '30 2 * * *', 'select app.flag_scan()');
