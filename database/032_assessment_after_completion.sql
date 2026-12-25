-- 032: assessment and certification (ticks and sheets) open only after the batch is completed (its end date has passed).
-- Run once, after 031.

create or replace function app.batch_completed(p_batch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.batches b where b.id = p_batch and b.batch_stage = 'live' and b.end_date < app.today_ist());
$$;

create or replace function app.progress_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not app.can_progress_batch(new.batch_id) then raise exception 'Not allowed for this batch'; end if;
  if not app.batch_completed(new.batch_id) then raise exception 'Assessment and certification open only after the batch is completed (after its end date)'; end if;
  if not exists (select 1 from public.batch_candidates bc where bc.batch_id = new.batch_id and bc.candidate_id = new.candidate_id) then
    raise exception 'The candidate is not in this batch';
  end if;
  if not new.assessed then new.certified := false; end if;
  if new.assessed and (tg_op = 'INSERT' or not old.assessed) then new.assessed_at := now(); end if;
  if not new.assessed then new.assessed_at := null; end if;
  if new.certified and (tg_op = 'INSERT' or not old.certified) then new.certified_at := now(); end if;
  if not new.certified then new.certified_at := null; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end;
$$;

create or replace function app.sheets_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.batches;
begin
  select * into b from public.batches where id = new.batch_id;
  if not app.can_progress_batch(new.batch_id) then raise exception 'Not allowed for this batch'; end if;
  if not app.batch_completed(new.batch_id) then raise exception 'Sheets can be uploaded only after the batch is completed (after its end date)'; end if;
  if split_part(new.storage_path, '/', 1) <> b.tc_id::text or split_part(new.storage_path, '/', 2) <> b.id::text then raise exception 'Wrong file location'; end if;
  return new;
end;
$$;
