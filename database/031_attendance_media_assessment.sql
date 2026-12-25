-- 031: Part 2 - daily attendance, trainer live-camera photos and video, assessment, certification, batch summary.
-- Run once, after 030. The 200 m check is stored (distance_m, outside_range) but NOT enforced yet.

create or replace function app.today_ist() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- distance in metres between two points
create or replace function app.distance_m(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric)
returns numeric language sql immutable as $$
  select case when lat1 is null or lon1 is null or lat2 is null or lon2 is null then null else
    round((6371000 * 2 * asin(sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)
    )))::numeric, 0) end
$$;

-- ------------------------------------------------------------------ who may do what
create or replace function app.is_batch_trainer(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.batches b join public.trainers t on t.id = b.trainer_id where b.id = p_batch and t.user_id = auth.uid());
$$;
create or replace function app.can_view_batch_ops(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.is_batch_trainer(p_batch) or exists (select 1 from public.batches b where b.id = p_batch and app.can_view_candidates(b.tc_id));
$$;
create or replace function app.can_progress_batch(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select app.is_batch_trainer(p_batch) or exists (select 1 from public.batches b where b.id = p_batch and app.batch_actor_ok(b.tc_id, array['TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']));
$$;
create or replace function app.batch_running(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.batches b where b.id = p_batch and b.batch_stage = 'live' and b.start_date <= app.today_ist());
$$;

-- ------------------------------------------------------------------ earlier days opened by the Centre Manager
create table public.attendance_open_days (
  batch_id   uuid not null references public.batches(id) on delete cascade,
  att_date   date not null,
  reason     text not null check (length(trim(reason)) > 0),
  opened_by  uuid default auth.uid() references public.profiles(id),
  opened_at  timestamptz not null default now(),
  primary key (batch_id, att_date)
);
alter table public.attendance_open_days enable row level security;

create or replace function app.open_days_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches; u uuid;
begin
  select * into b from public.batches where id = new.batch_id;
  if new.att_date >= app.today_ist() then raise exception 'Only an earlier day needs to be opened. Today is always open'; end if;
  if new.att_date < b.start_date or new.att_date > b.end_date then raise exception 'The day is outside the batch dates'; end if;
  new.reason := trim(new.reason);
  select t.user_id into u from public.trainers t where t.id = b.trainer_id;
  if u is not null then
    insert into public.notifications (user_id, kind, message)
    values (u, 'info', 'Batch ' || b.code || ': ' || to_char(new.att_date, 'DD/MM/YYYY') || ' was opened for you to fill attendance and photos. Reason: ' || new.reason);
  end if;
  return new;
end;
$$;
create trigger open_days_guard_trg before insert on public.attendance_open_days for each row execute function app.open_days_guard();
create trigger audit_open_days after insert or update or delete on public.attendance_open_days for each row execute function app.audit_row();
create policy open_days_read on public.attendance_open_days for select to authenticated using (app.can_view_batch_ops(batch_id));
create policy open_days_write on public.attendance_open_days for all to authenticated
  using (exists (select 1 from public.batches b where b.id = batch_id and app.batch_actor_ok(b.tc_id, array['TC_CM','ZONE_COMMANDER'])))
  with check (exists (select 1 from public.batches b where b.id = batch_id and app.batch_actor_ok(b.tc_id, array['TC_CM','ZONE_COMMANDER'])));

-- A day can be filled if it is today, or the Centre Manager opened it.
create or replace function app.day_is_open(p_batch uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select p_date = app.today_ist() or exists (select 1 from public.attendance_open_days o where o.batch_id = p_batch and o.att_date = p_date);
$$;

-- ------------------------------------------------------------------ candidate attendance
create table public.candidate_attendance (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batches(id) on delete cascade,
  candidate_id  uuid not null references public.candidates(id),
  att_date      date not null,
  status        text not null check (status in ('P','A')),
  source        text not null default 'trainer' check (source in ('trainer','biometric')),  -- biometric: for the later portal sync
  external_ref  text,
  marked_by     uuid default auth.uid() references public.profiles(id),
  marked_at     timestamptz not null default now(),
  unique (batch_id, candidate_id, att_date)
);
create index candidate_attendance_day_idx on public.candidate_attendance (batch_id, att_date);
alter table public.candidate_attendance enable row level security;

create or replace function app.attendance_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = new.batch_id;
  if new.source = 'trainer' and not app.is_batch_trainer(new.batch_id) then raise exception 'Only the trainer of the batch marks the attendance'; end if;
  if not app.batch_running(new.batch_id) then raise exception 'Attendance can be marked only after the batch is approved and started'; end if;
  if new.att_date < b.start_date or new.att_date > b.end_date then raise exception 'The date is outside the batch dates'; end if;
  if new.att_date > app.today_ist() then raise exception 'Attendance of a future day cannot be marked'; end if;
  if new.source = 'trainer' and not app.day_is_open(new.batch_id, new.att_date) then
    raise exception 'Attendance can be marked only on the same day. Ask the Centre Manager to open %', to_char(new.att_date, 'DD/MM/YYYY');
  end if;
  if not exists (select 1 from public.batch_candidates bc where bc.batch_id = new.batch_id and bc.candidate_id = new.candidate_id) then
    raise exception 'The candidate is not in this batch';
  end if;
  new.marked_by := auth.uid(); new.marked_at := now();
  return new;
end;
$$;
create trigger attendance_guard_trg before insert or update on public.candidate_attendance for each row execute function app.attendance_guard();
create trigger audit_attendance after insert or update or delete on public.candidate_attendance for each row execute function app.audit_row();
create policy attendance_read on public.candidate_attendance for select to authenticated using (app.can_view_batch_ops(batch_id));
create policy attendance_insert on public.candidate_attendance for insert to authenticated with check (app.is_batch_trainer(batch_id));
create policy attendance_update on public.candidate_attendance for update to authenticated using (app.is_batch_trainer(batch_id)) with check (app.is_batch_trainer(batch_id));

-- ------------------------------------------------------------------ daily photos and video (live camera, geotagged)
create table public.batch_day_media (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batches(id) on delete cascade,
  att_date      date not null,
  kind          text not null check (kind in ('entry','first_half','second_half','exit','video')),
  storage_path  text not null,
  file_name     text,
  captured_at   timestamptz not null,
  latitude      numeric(9,6) not null,
  longitude     numeric(9,6) not null,
  accuracy_m    numeric,
  distance_m    numeric,           -- from the centre; null while the centre has no coordinates
  outside_range boolean,           -- true when more than 200 m (stored only, not blocking for now)
  uploaded_by   uuid default auth.uid() references public.profiles(id),
  uploaded_at   timestamptz not null default now(),
  unique (batch_id, att_date, kind)
);
alter table public.batch_day_media enable row level security;

create or replace function app.day_media_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches; tc public.training_centres;
begin
  select * into b from public.batches where id = new.batch_id;
  if not app.is_batch_trainer(new.batch_id) then raise exception 'Only the trainer of the batch uploads the daily photos and video'; end if;
  if not app.batch_running(new.batch_id) then raise exception 'Photos can be uploaded only after the batch is approved and started'; end if;
  if new.att_date < b.start_date or new.att_date > b.end_date or new.att_date > app.today_ist() then raise exception 'The date is outside the batch dates'; end if;
  if not app.day_is_open(new.batch_id, new.att_date) then
    raise exception 'Photos can be uploaded only on the same day. Ask the Centre Manager to open %', to_char(new.att_date, 'DD/MM/YYYY');
  end if;
  if new.captured_at < now() - interval '30 minutes' or new.captured_at > now() + interval '10 minutes' then
    raise exception 'The photo or video must be taken just now with the camera';
  end if;
  if split_part(new.storage_path, '/', 1) <> b.tc_id::text or split_part(new.storage_path, '/', 2) <> b.id::text then raise exception 'Wrong file location'; end if;
  select * into tc from public.training_centres where id = b.tc_id;
  new.distance_m := app.distance_m(new.latitude, new.longitude, tc.latitude, tc.longitude);
  new.outside_range := case when new.distance_m is null then null else new.distance_m > 200 end;
  new.uploaded_by := auth.uid(); new.uploaded_at := now();
  return new;
end;
$$;
create trigger day_media_guard_trg before insert or update on public.batch_day_media for each row execute function app.day_media_guard();
create trigger audit_day_media after insert or update or delete on public.batch_day_media for each row execute function app.audit_row();
create policy day_media_read on public.batch_day_media for select to authenticated using (app.can_view_batch_ops(batch_id));
create policy day_media_insert on public.batch_day_media for insert to authenticated with check (app.is_batch_trainer(batch_id));
create policy day_media_update on public.batch_day_media for update to authenticated using (app.is_batch_trainer(batch_id)) with check (app.is_batch_trainer(batch_id));

-- ------------------------------------------------------------------ assessment and certification
create table public.candidate_progress (
  batch_id      uuid not null references public.batches(id) on delete cascade,
  candidate_id  uuid not null references public.candidates(id),
  assessed      boolean not null default false,
  assessed_at   timestamptz,
  certified     boolean not null default false,
  certified_at  timestamptz,
  updated_by    uuid default auth.uid() references public.profiles(id),
  updated_at    timestamptz not null default now(),
  primary key (batch_id, candidate_id)
);
alter table public.candidate_progress enable row level security;

create or replace function app.progress_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not app.can_progress_batch(new.batch_id) then raise exception 'Not allowed for this batch'; end if;
  if not app.batch_running(new.batch_id) then raise exception 'Assessment and certification start only after the batch has started'; end if;
  if not exists (select 1 from public.batch_candidates bc where bc.batch_id = new.batch_id and bc.candidate_id = new.candidate_id) then
    raise exception 'The candidate is not in this batch';
  end if;
  if not new.assessed then new.certified := false; end if;
  if new.certified and not new.assessed then raise exception 'A candidate must be assessed before certification'; end if;
  if new.assessed and (tg_op = 'INSERT' or not old.assessed) then new.assessed_at := now(); end if;
  if not new.assessed then new.assessed_at := null; end if;
  if new.certified and (tg_op = 'INSERT' or not old.certified) then new.certified_at := now(); end if;
  if not new.certified then new.certified_at := null; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end;
$$;
create trigger progress_guard_trg before insert or update on public.candidate_progress for each row execute function app.progress_guard();
create trigger audit_progress after insert or update or delete on public.candidate_progress for each row execute function app.audit_row();
create policy progress_read on public.candidate_progress for select to authenticated using (app.can_view_batch_ops(batch_id));
create policy progress_insert on public.candidate_progress for insert to authenticated with check (app.can_progress_batch(batch_id));
create policy progress_update on public.candidate_progress for update to authenticated using (app.can_progress_batch(batch_id)) with check (app.can_progress_batch(batch_id));

create table public.batch_sheets (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batches(id) on delete cascade,
  kind          text not null check (kind in ('assessment','certification')),
  file_name     text not null,
  storage_path  text not null,
  uploaded_by   uuid default auth.uid() references public.profiles(id),
  uploaded_at   timestamptz not null default now()
);
alter table public.batch_sheets enable row level security;
create or replace function app.sheets_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = new.batch_id;
  if not app.can_progress_batch(new.batch_id) then raise exception 'Not allowed for this batch'; end if;
  if not app.batch_running(new.batch_id) then raise exception 'Sheets can be uploaded only after the batch has started'; end if;
  if split_part(new.storage_path, '/', 1) <> b.tc_id::text or split_part(new.storage_path, '/', 2) <> b.id::text then raise exception 'Wrong file location'; end if;
  return new;
end;
$$;
create trigger sheets_guard_trg before insert on public.batch_sheets for each row execute function app.sheets_guard();
create trigger audit_sheets after insert or update or delete on public.batch_sheets for each row execute function app.audit_row();
create policy sheets_read on public.batch_sheets for select to authenticated using (app.can_view_batch_ops(batch_id));
create policy sheets_insert on public.batch_sheets for insert to authenticated with check (app.can_progress_batch(batch_id));
create policy sheets_delete on public.batch_sheets for delete to authenticated using (app.can_progress_batch(batch_id));

-- ------------------------------------------------------------------ private storage
insert into storage.buckets (id, name, public) values ('batch-media', 'batch-media', false) on conflict (id) do nothing;
create policy batch_media_read_f on storage.objects for select to authenticated
  using (bucket_id = 'batch-media' and app.can_view_candidates(app.tc_id_from_path(name)));
create policy batch_media_insert_f on storage.objects for insert to authenticated
  with check (bucket_id = 'batch-media' and app.has_any_role(array['TC_TRAINER','TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(app.tc_id_from_path(name)));
create policy batch_media_delete_f on storage.objects for delete to authenticated
  using (bucket_id = 'batch-media' and app.has_any_role(array['TC_TRAINER','TC_CM','TC_ADMIN_MIS','ZONE_COMMANDER']) and app.can_access_tc(app.tc_id_from_path(name)));

-- ------------------------------------------------------------------ batch-wise summary (follows the viewer's own access)
create or replace view public.batch_ops_summary with (security_invoker = true) as
select b.id as batch_id, b.code, b.tc_id, b.start_date, b.end_date, b.candidates as enrolled,
  greatest(0, least(app.today_ist(), b.end_date) - b.start_date + 1) as days_elapsed,
  (select count(distinct a.att_date) from public.candidate_attendance a where a.batch_id = b.id) as days_marked,
  (select round(100.0 * count(*) filter (where a.status = 'P') / nullif(count(*), 0), 1) from public.candidate_attendance a where a.batch_id = b.id) as present_pct,
  (select count(*) from (select m.att_date from public.batch_day_media m where m.batch_id = b.id group by m.att_date
     having count(*) filter (where m.kind <> 'video') = 4 and count(*) filter (where m.kind = 'video') >= 1) x) as media_complete_days,
  (select count(*) from public.batch_day_media m where m.batch_id = b.id and m.outside_range) as media_outside_range,
  (select count(*) from public.candidate_progress p where p.batch_id = b.id and p.assessed) as assessed,
  (select count(*) from public.candidate_progress p where p.batch_id = b.id and p.certified) as certified,
  (select count(*) from public.batch_sheets s where s.batch_id = b.id and s.kind = 'assessment') as assessment_sheets,
  (select count(*) from public.batch_sheets s where s.batch_id = b.id and s.kind = 'certification') as certification_sheets
from public.batches b
where b.batch_stage = 'live' and b.start_date <= app.today_ist();
grant select on public.batch_ops_summary to authenticated;
