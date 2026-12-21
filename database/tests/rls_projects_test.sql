\set ON_ERROR_STOP off
-- Run after 001-006, 008, 009, 010 on a scratch database. Users: bd, avp (Z1), avp2 (Z2), admin, acc, audit.
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000c1','bd@x'),('00000000-0000-0000-0000-0000000000c2','avp@x'),
 ('00000000-0000-0000-0000-0000000000c3','avp2@x'),('00000000-0000-0000-0000-0000000000c4','acc@x'),
 ('00000000-0000-0000-0000-0000000000c5','admin@x'),('00000000-0000-0000-0000-0000000000c6','audit@x');
insert into user_scopes(user_id,role_code,scope_type,scope_id) values
 ('00000000-0000-0000-0000-0000000000c1','BD','global',null),
 ('00000000-0000-0000-0000-0000000000c2','ZONE_COMMANDER','zone',(select id from zones where code='Z1')),
 ('00000000-0000-0000-0000-0000000000c3','ZONE_COMMANDER','zone',(select id from zones where code='Z2')),
 ('00000000-0000-0000-0000-0000000000c4','ACCOUNTS','global',null),
 ('00000000-0000-0000-0000-0000000000c5','HO_ADMIN','global',null),
 ('00000000-0000-0000-0000-0000000000c6','AUDIT','global',null);
grant usage on schema public, app, auth to authenticated;
grant all on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema app to authenticated;
grant execute on all functions in schema public to authenticated;
insert into training_partners(name) values ('Partner One');
insert into trades(code,name) values ('CARP','Carpenter');
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u, false); end $$;
-- tenders: one won (GJ), one still in go
reset role;
insert into tenders(tender_ref,title,department,state_id,status,assigned_to,entered_by)
 values ('W1','Won GJ','GSDM',(select id from states where code='GJ'),'won','00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000c1'),
        ('G1','Go GJ','GSDM',(select id from states where code='GJ'),'go','00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000c1');
select id as tr1 from trades limit 1 \gset
select id as tp1 from training_partners limit 1 \gset
select id as w1 from tenders where tender_ref='W1' \gset
select id as g1 from tenders where tender_ref='G1' \gset
set role authenticated;

\echo '--- AVP creates a draft from the won tender; code is generated (expect ok, code PRJ-...)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
insert into projects(scheme_id,name,tender_id,department)
 values ((select id from schemes limit 1),'GJ Project',:'w1','GSDM') returning code;
\echo '--- from a tender that is not won (expect error)'
insert into projects(scheme_id,name,tender_id) values ((select id from schemes limit 1),'bad',:'g1');
\echo '--- second project from the same tender (expect error: unique)'
insert into projects(scheme_id,name,tender_id) values ((select id from schemes limit 1),'dup',:'w1');
\echo '--- Z2 AVP cannot create from a Z1 tender (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
insert into projects(scheme_id,name,tender_id) values ((select id from schemes limit 1),'x',:'w1');
\echo '--- BD / Admin cannot create (expect errors)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into projects(scheme_id,name) values ((select id from schemes limit 1),'bd');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
insert into projects(scheme_id,name) values ((select id from schemes limit 1),'admin');

\echo '--- AVP fills the draft'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
\echo '--- submit while incomplete (expect error listing what is missing)'
update projects set status='pending_approval' where name='GJ Project';
update projects set work_order_no='WO/1', work_order_date='2026-12-01', start_date='2026-12-15', end_date='2027-12-14' where name='GJ Project';
update projects set master_target=500 where name='GJ Project';
insert into project_states(project_id,state_id,target) select id,(select id from states where code='GJ'),400 from projects where name='GJ Project';
\echo '--- state outside the AVP zone (expect error)'
insert into project_states(project_id,state_id,target) select id,(select id from states where code='RJ'),100 from projects where name='GJ Project';
insert into project_job_roles(project_id,trade_id,target,theory_hours,practical_hours,ojt_hours,ojt_paid,rate_per_hour) select id,:'tr1',500,40,160,100,false,30 from projects where name='GJ Project';
\echo '--- cost per candidate: OJT unpaid -> (40+160)*30 = 6000 (expect 6000, 200 payable hours)'
select payable_hours, cost_per_candidate from project_job_roles;
update project_job_roles set ojt_paid=true;
\echo '--- OJT paid -> (40+160+100)*30 = 9000 (expect 9000)'
select cost_per_candidate from project_job_roles;
insert into project_allocations(project_id,dimension,category,target) select id,'gender','Female',250 from projects where name='GJ Project';
\echo '--- invalid category (expect error)'
insert into project_allocations(project_id,dimension,category,target) select id,'poverty','Rich',10 from projects where name='GJ Project';
insert into project_tranches(project_id,seq,name,percent,milestone) select id,1,'Tranche 1',30,'Training completed' from projects where name='GJ Project';
\echo '--- percent 0 (expect error)'
insert into project_tranches(project_id,seq,name,percent) select id,9,'zero',0 from projects where name='GJ Project';
insert into project_tranches(project_id,seq,name,percent) select id,2,'Tranche 2',60 from projects where name='GJ Project';
insert into project_tps(project_id,tp_id) select p.id,:'tp1' from projects p where p.name='GJ Project';
\echo '--- cap: state total 600 against master 500 (expect error); gender 250 + 300 > 500 (expect error)'
insert into project_states(project_id,state_id,target) select id,(select id from states where code='MH'),200 from projects where name='GJ Project';
insert into project_allocations(project_id,dimension,category,target) select id,'gender','Male',300 from projects where name='GJ Project';
\echo '--- residential: tranches by component with a milestone'
update projects set stay_type='both' where name='GJ Project';
insert into project_residential_rates(project_id,category,location,rate_per_day) select id,'Category 1','Ahmedabad',375 from projects where name='GJ Project';
insert into project_residential_rates(project_id,category,location,rate_per_day) select id,'Category 3','Kheralu',250 from projects where name='GJ Project';
update project_job_roles set holiday_days=3;
\echo '--- total hours (40+160+100=300) and 3 holidays'
select total_hours, holiday_days from project_job_roles;
insert into project_tranches(project_id,seq,name,percent,component,milestone,offset_days) select id,1,'Residential 1',50,'residential','Batch start date',10 from projects where name='GJ Project';
\echo '--- tranche cap: training 90 + 20 > 100 (expect error)'
insert into project_tranches(project_id,seq,name,percent) select id,7,'extra',20 from projects where name='GJ Project';
\echo '--- submit: states 400 of 500, gender 250 of 500, tranches 90 (expect error listing all three)'
update projects set status='pending_approval' where name='GJ Project';
update project_states set target=500;
update project_allocations set target=500;
update project_tranches set percent=70 where name='Tranche 2';
insert into project_tranches(project_id,seq,name,percent,component,milestone) select id,2,'Residential 2',50,'residential',null from projects where name='GJ Project';
\echo '--- submit complete project (expect ok)'
update projects set status='pending_approval' where name='GJ Project';
\echo '--- editing while waiting for approval (expect error / 0 rows)'
update projects set name='changed' where name='GJ Project';
delete from project_tranches;
\echo '--- Admin sees it, cannot edit details (expect error), notification exists'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
select 'admin sees projects', count(*) from projects;
update projects set name='admin edit' where name='GJ Project';
select 'admin notifications', count(*) from notifications where kind='approval_needed';
\echo '--- Audit and Z2 AVP see none'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3'); select 'avp2', count(*) from projects;
\echo '--- Admin returns without a reason (expect error), with a reason (ok)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='draft' where name='GJ Project';
update projects set status='draft', approval_note='Fix targets' where name='GJ Project';
reset role; select 'avp notified', count(*) from notifications where user_id='00000000-0000-0000-0000-0000000000c2' and message like 'Project returned%'; set role authenticated;
\echo '--- AVP resubmits, admin approves (expect ok); creator cannot approve'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set status='pending_approval' where name='GJ Project';
update projects set status='active' where name='GJ Project';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='active' where name='GJ Project';
select code,status,approved_by is not null as approved from projects;
\echo '--- Accounts notified of approval'
reset role; select 'acc notified', count(*) from notifications where user_id='00000000-0000-0000-0000-0000000000c4' and message like 'Project approved%'; set role authenticated;
\echo '--- direct edit of an approved project is refused (expect error x2: project and tranche)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set name='sneaky' where name='GJ Project';
update project_tranches set name='sneaky' where seq=2;
\echo '--- Admin cannot start the edit (expect error); AVP starts it (ok, on hold = revising)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='revising' where name='GJ Project';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set status='revising' where name='GJ Project';
select status, resume_status from projects;
\echo '--- AVP edits while revising (ok); admin cannot edit (expect error / 0 rows)'
update projects set name='GJ Project (revised)' where name='GJ Project';
update project_tranches set name='Final tranche' where seq=2;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set name='admin edit' where name='GJ Project (revised)';
update project_tranches set name='admin tranche' where seq=2;
\echo '--- AVP submits changes (ok); then nobody can edit (expect error x2)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set status='pending_approval' where name='GJ Project (revised)';
update projects set name='more' where name='GJ Project (revised)';
update project_tranches set name='more' where seq=2;
select status, resume_status from projects;
reset role; select 'admin notified of changes', count(*) from notifications where user_id='00000000-0000-0000-0000-0000000000c5' and message like 'Changes to project%'; set role authenticated;
\echo '--- Admin returns changes without reason (error), with reason (ok -> revising)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='revising' where name='GJ Project (revised)';
update projects set status='revising', approval_note='Check tranche' where name='GJ Project (revised)';
select status from projects;
\echo '--- AVP resubmits, admin approves -> back to active, resume cleared'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set status='pending_approval' where name='GJ Project (revised)';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='active' where name='GJ Project (revised)';
select name, status, resume_status from projects;

\echo '--- Admin closes (ok)'
update projects set status='closed' where code like 'PRJ%';
select status from projects;
\echo '--- closed project: AVP revises, submits; admin approves back to closed'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
update projects set status='revising' where code like 'PRJ%';
update projects set department='GSDM revised' where code like 'PRJ%';
update projects set status='pending_approval' where code like 'PRJ%';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
update projects set status='closed' where code like 'PRJ%';
select department, status, resume_status from projects;
