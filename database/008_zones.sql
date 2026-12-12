-- 008_zones.sql
-- Why: ICA's three zones, each looked after by an AVP (Zone Commander), and the states and union
-- territories in each. Union territories sit with the zone they belong to geographically.
-- Pan-India tenders are seen and decided only by the AVP of the zone flagged handles_pan_india
-- (Zone 1), or by the AVP a tender is assigned to; the other AVPs do not see them.
-- Design doc: section 2 (roles and scope) and stage 1 to 3 of section 3.

alter table public.zones add column if not exists handles_pan_india boolean not null default false;
create unique index if not exists zones_one_pan_india on public.zones (handles_pan_india) where handles_pan_india;

insert into public.zones (code, name, handles_pan_india) values
  ('Z1', 'Zone 1 - West, South and Delhi', true),
  ('Z2', 'Zone 2 - North', false),
  ('Z3', 'Zone 3 - East and North-East', false)
on conflict (code) do update set name = excluded.name, handles_pan_india = excluded.handles_pan_india;

update public.states s set zone_id = z.id
from public.zones z
join (values
  ('Z1','GJ'),('Z1','MH'),('Z1','GA'),('Z1','DD'),('Z1','MP'),('Z1','KA'),('Z1','AP'),('Z1','TS'),
  ('Z1','TN'),('Z1','KL'),('Z1','PY'),('Z1','LD'),('Z1','DL'),
  ('Z2','RJ'),('Z2','HR'),('Z2','PB'),('Z2','HP'),('Z2','UK'),('Z2','UP'),('Z2','JK'),('Z2','CH'),('Z2','LA'),
  ('Z3','WB'),('Z3','OD'),('Z3','BR'),('Z3','JH'),('Z3','AS'),('Z3','AR'),('Z3','MN'),('Z3','ML'),('Z3','MZ'),
  ('Z3','CG'),('Z3','AN'),('Z3','NL'),('Z3','TR'),('Z3','SK')
) as m(zone_code, state_code) on m.zone_code = z.code
where s.code = m.state_code;

create or replace function app.can_decide_tender(p_tender uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.is_admin()
      or (app.has_role('ZONE_COMMANDER') and exists (
            select 1 from public.tenders t
            where t.id = p_tender
              and (
                t.assigned_to = auth.uid()
                or (t.state_id is not null and app.in_state_scope(t.state_id))
                or (t.state_id is null and exists (
                      select 1 from public.zones z
                      where z.handles_pan_india and app.has_scope('zone', z.id)))
              )
         ));
$$;

-- Pan-India tenders are visible to, and decided by, only the AVP of the pan-India zone (Zone 1)
-- or the AVP the tender is assigned to. The other AVPs do not see them.
create or replace function app.can_see_tender(p_tender uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select app.has_any_role(array['HO_ADMIN','BD','ACCOUNTS','MANAGEMENT','PAYMENT'])
      or app.can_decide_tender(p_tender);
$$;


drop policy tenders_update on public.tenders;
create policy tenders_update on public.tenders
  for update to authenticated
  using (app.has_any_role(array['HO_ADMIN','BD']) or app.can_decide_tender(id))
  with check (app.has_any_role(array['HO_ADMIN','BD']) or app.can_decide_tender(id));

drop policy tpr_insert on public.tender_payment_requests;
create policy tpr_insert on public.tender_payment_requests
  for insert to authenticated
  with check (
    status = 'requested'
    and app.can_decide_tender(tender_id)
    and exists (select 1 from public.tenders t where t.id = tender_id and t.status in ('go','submitted','won'))
  );
