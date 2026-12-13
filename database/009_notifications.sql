-- 009_notifications.sql
-- Why: every time work moves to someone else they need to be told in the system (the design asks
-- for flags and notifications wherever an action is waiting). A row is written for each person who
-- must act: the AVP when BD enters a tender, Accounts when the AVP raises a request, the Payment
-- team when Accounts has made its entry, the AVP when a payment is done or all requests are
-- complete, and BD when the AVP decides or the result is known. Email sending is added later
-- (Supabase Edge Function); these rows are what the bell in the app reads.
-- Design doc: section 7 (flags) and the tender fee / EMD / PBG paragraph in section 3.

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  tender_id  uuid references public.tenders(id) on delete cascade,
  kind       text not null,
  message    text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);
alter table public.notifications enable row level security;

create policy notifications_read_own on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No insert policy: only the security definer functions below write notifications.

-- A user may only set read_at on their own notification.
create or replace function app.notifications_guard()
returns trigger language plpgsql as $$
begin
  if (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') then
    raise exception 'Only read_at can change on a notification';
  end if;
  return new;
end;
$$;
create trigger notifications_guard_trg before update on public.notifications
  for each row execute function app.notifications_guard();

-- ---------------------------------------------------------------- senders
create or replace function app.notify_roles(p_roles text[], p_tender uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, tender_id, kind, message)
  select distinct us.user_id, p_tender, p_kind, p_message
  from public.user_scopes us join public.profiles p on p.id = us.user_id
  where us.role_code = any (p_roles) and p.is_active;
$$;

create or replace function app.notify_user(p_user uuid, p_tender uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, tender_id, kind, message)
  select p_user, p_tender, p_kind, p_message
  where p_user is not null and exists (select 1 from public.profiles where id = p_user and is_active);
$$;

-- The AVPs who can act on a tender: the assigned AVP, the AVP of the state's zone, or for
-- pan-India tenders the AVP of the pan-India zone.
create or replace function app.notify_avps(p_tender uuid, p_kind text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, tender_id, kind, message)
  select distinct us.user_id, p_tender, p_kind, p_message
  from public.tenders t
  join public.user_scopes us on us.role_code = 'ZONE_COMMANDER'
  join public.profiles p on p.id = us.user_id and p.is_active
  where t.id = p_tender
    and (
      t.assigned_to = us.user_id
      or (t.state_id is not null and exists (
            select 1 from public.states s where s.id = t.state_id and s.zone_id is not null
              and us.scope_type = 'zone' and us.scope_id = s.zone_id))
      or (t.state_id is null and exists (
            select 1 from public.zones z where z.handles_pan_india and us.scope_type = 'zone' and us.scope_id = z.id))
    );
$$;

-- ---------------------------------------------------------------- triggers
create or replace function app.tender_label(p_tender uuid)
returns text language sql stable security definer set search_path = public as $$
  select tender_ref || ' - ' || title from public.tenders where id = p_tender;
$$;

create or replace function app.tenders_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_label text := new.tender_ref || ' - ' || new.title;
begin
  if tg_op = 'INSERT' then
    perform app.notify_avps(new.id, 'decision_needed', 'New tender ' || v_label || ' needs your go / no-bid decision.');
    return new;
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    perform app.notify_user(new.assigned_to, new.id, 'decision_needed', 'Tender ' || v_label || ' is assigned to you.');
  end if;
  if new.status is distinct from old.status then
    if new.status = 'go' then
      perform app.notify_roles(array['BD'], new.id, 'info', 'AVP decided to bid (Go): ' || v_label || '. Please help prepare the bid.');
    elsif new.status = 'no_go' then
      perform app.notify_roles(array['BD'], new.id, 'info', 'AVP decided No bid: ' || v_label || '.');
    elsif new.status = 'submitted' then
      perform app.notify_roles(array['BD'], new.id, 'info', 'Bid submitted: ' || v_label || '.');
    elsif new.status = 'won' then
      perform app.notify_roles(array['BD','ACCOUNTS'], new.id, 'info', 'Tender won: ' || v_label || '.');
      perform app.notify_avps(new.id, 'action', 'Tender won: ' || v_label || '. Next step is project creation and any PBG request.');
    elsif new.status = 'lost' then
      perform app.notify_roles(array['BD'], new.id, 'info', 'Tender lost: ' || v_label || '.');
      perform app.notify_avps(new.id, 'info', 'Tender lost: ' || v_label || '.');
    end if;
  end if;
  return new;
end;
$$;
create trigger tenders_notify_trg after insert or update on public.tenders
  for each row execute function app.tenders_notify();

create or replace function app.requests_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_label text := app.tender_label(new.tender_id);
  v_kind  text := case new.kind when 'tender_fee' then 'Tender fee' when 'emd' then 'EMD' else 'PBG' end;
begin
  if tg_op = 'INSERT' then
    perform app.notify_roles(array['ACCOUNTS'], new.tender_id, 'accounts_action',
      v_kind || ' of Rs ' || new.amount || ' for ' || v_label || ' needs your entry' ||
      coalesce(' (needed by ' || to_char(new.needed_by, 'DD Mon YYYY') || ')', '') || '.');
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'entered' then
      perform app.notify_roles(array['PAYMENT'], new.tender_id, 'payment_action',
        'Please pay ' || v_kind || ' of Rs ' || new.amount || ' for ' || v_label || '. Accounts entry: ' || coalesce(new.entry_ref, '-') || '.');
      perform app.notify_user(new.requested_by, new.tender_id, 'info', 'Accounts has entered the ' || v_kind || ' request for ' || v_label || '. It now waits for the Payment team.');
    elsif new.status = 'paid' then
      perform app.notify_user(new.requested_by, new.tender_id, 'info', v_kind || ' paid for ' || v_label || ' (ref ' || coalesce(new.reference_no, '-') || '). Proof is uploaded.');
    elsif new.status = 'not_required' then
      perform app.notify_user(new.requested_by, new.tender_id, 'info', 'Accounts marked the ' || v_kind || ' request for ' || v_label || ' as not required.');
    end if;
    -- everything requested is done: tell the AVP the bid can be submitted
    if new.status in ('paid','not_required')
       and not exists (select 1 from public.tender_payment_requests r where r.tender_id = new.tender_id and r.status in ('requested','entered'))
       and exists (select 1 from public.tenders t where t.id = new.tender_id and t.status = 'go') then
      perform app.notify_user(new.requested_by, new.tender_id, 'action', 'All fee / EMD / PBG requests are complete for ' || v_label || '. The bid can now be submitted.');
    end if;
  end if;
  return new;
end;
$$;
create trigger requests_notify_trg after insert or update on public.tender_payment_requests
  for each row execute function app.requests_notify();
