-- 030: a candidate must be at least 17 years 6 months old on the day of entry; empty optional fields are saved as empty (null).
-- Run after 029. Safe to run more than once.

create or replace function app.candidates_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.father_name := nullif(trim(new.father_name), '');
  new.religion := nullif(trim(new.religion), '');
  new.email := nullif(trim(new.email), '');
  if tg_op = 'INSERT' then
    new.code := 'CND-' || lpad(nextval('public.candidate_code_seq')::text, 6, '0');
  else
    if new.tc_id <> old.tc_id then raise exception 'The centre of a candidate cannot be changed'; end if;
    if app.candidate_locked(old.id) then raise exception 'This candidate is on a batch that has started. The details can no longer be changed'; end if;
    new.code := old.code;
  end if;
  if (tg_op = 'INSERT' or new.dob is distinct from old.dob) and new.dob > (current_date - interval '17 years 6 months')::date then
    raise exception 'The candidate must be at least 17 years 6 months old. The date of birth % is too recent', new.dob;
  end if;
  new.full_name := trim(new.full_name); new.address := trim(new.address);
  new.updated_at := now();
  return new;
end;
$$;
