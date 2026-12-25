-- 024: a residential cost per candidate on each job role (master) and on each project job role.
-- It is a fixed amount per residential candidate. When it is set (more than 0) it is used for billing and for the centre's
-- residential payout; when it is 0 the older rule applies (training days x residential rate per day for the centre's city).
alter table public.trades add column if not exists residential_cost_per_candidate numeric(12,2) not null default 0 check (residential_cost_per_candidate >= 0);
alter table public.project_job_roles add column if not exists residential_cost_per_candidate numeric(12,2) not null default 0 check (residential_cost_per_candidate >= 0);

create or replace function app.project_missing(p_project uuid)
returns text[]
language plpgsql stable security definer
set search_path = public
as $$
declare
  p public.projects%rowtype;
  v text[] := '{}';
  v_pct numeric;
  v_sum bigint;
  d text;
begin
  select * into p from public.projects where id = p_project;
  if p.work_order_no is null or p.work_order_date is null then v := array_append(v, 'work order number and date'); end if;
  if p.tp_id is null then v := array_append(v, 'the training partner (ICA entity) that runs and bills the project'); end if;
  if p.start_date is null or p.end_date is null then v := array_append(v, 'start and end dates'); end if;
  if coalesce(p.master_target, 0) <= 0 then
    v := array_append(v, 'master target (total number of candidates)');
  else
    select coalesce(sum(target), 0) into v_sum from public.project_states where project_id = p_project;
    if v_sum <> p.master_target then v := array_append(v, 'state-wise targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')'); end if;
    select coalesce(sum(target), 0) into v_sum from public.project_job_roles where project_id = p_project;
    if v_sum <> p.master_target then v := array_append(v, 'job role targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')'); end if;
    foreach d in array array['district','gender','caste','poverty','residential'] loop
      select coalesce(sum(target), 0) into v_sum from public.project_allocations where project_id = p_project and dimension = d;
      if v_sum > 0 and v_sum <> p.master_target then
        v := array_append(v, d || '-wise targets adding up to the master target (now ' || v_sum || ' of ' || p.master_target || ')');
      end if;
    end loop;
  end if;
  if exists (select 1 from public.project_job_roles where project_id = p_project and (payable_hours <= 0 or rate_per_hour <= 0)) then
    v := array_append(v, 'training hours and rate per hour for every job role');
  end if;
  select coalesce(sum(percent), 0) into v_pct from public.project_tranches where project_id = p_project and component = 'training';
  if v_pct <> 100 then v := array_append(v, 'training payment tranches adding up to 100 percent (now ' || v_pct || ')'); end if;
  if p.stay_type <> 'non_residential' then
    if exists (select 1 from public.project_job_roles where project_id = p_project and residential_cost_per_candidate <= 0)
       and not exists (select 1 from public.project_residential_rates where project_id = p_project) then
      v := array_append(v, 'a residential cost per candidate for every job role (or a residential rate per day)');
    end if;
    select coalesce(sum(percent), 0) into v_pct from public.project_tranches where project_id = p_project and component = 'residential';
    if v_pct <> 100 then v := array_append(v, 'residential payment tranches adding up to 100 percent (now ' || v_pct || ')'); end if;
  end if;
  return v;
end;
$$;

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
  -- a fixed residential cost per candidate on the job role wins; otherwise training days x the city's rate per day
  v_res := case when jr.residential_cost_per_candidate > 0 then b.residential_candidates * jr.residential_cost_per_candidate
                when v_rate is null then null
                else b.residential_candidates * v_days * v_rate end;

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
