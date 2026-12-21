\set ON_ERROR_STOP off
-- Run after 001-006, 008-010, 012, 013, 015, 016 on a scratch database (see README).
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000d1','tcm@x'),('00000000-0000-0000-0000-0000000000d2','avp@x'),
 ('00000000-0000-0000-0000-0000000000d3','avp1b@x'),('00000000-0000-0000-0000-0000000000d4','acc@x'),
 ('00000000-0000-0000-0000-0000000000d5','admin@x'),('00000000-0000-0000-0000-0000000000d6','avp2@x');
grant usage on schema public, app, auth to authenticated;
grant all on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema app to authenticated;
grant execute on all functions in schema public to authenticated;
insert into training_partners(name,legal_name,short_code,address,city,state_name,pincode,pan,gst,bank_account_holder,bank_name,bank_branch,bank_account_no,bank_account_type,bank_ifsc)
 values ('ICA Edu Skills','ICA Edu Skills Pvt. Ltd.','ICAES','Navrangpura','Ahmedabad','Gujarat','380009','AAACI1234C','24AAACI1234C1Z5','ICA Edu Skills Pvt. Ltd.','HDFC Bank','Ashram Road','50200012345678','current','HDFC0000123');
insert into trades(code,name) values ('TAIL','Tailor');
insert into training_centres(code,name,tp_id,state_id,location,offers_residential,washroom_boys,washroom_girls)
 select 'TC1','Ahmedabad Centre',(select id from training_partners limit 1),(select id from states where code='GJ'),'Ahmedabad',true,2,2;
insert into projects(scheme_id,tp_id,name,code,status,created_by,master_target,stay_type,hours_per_day,billing_dept_name,billing_account_no,billing_pan,billing_tan,billing_gst)
 values ((select id from schemes limit 1),(select id from training_partners limit 1),'GJ Project','PRJ-T-1','active','00000000-0000-0000-0000-0000000000d2',100,'both',8,'GSDM','1234567890','AAAPL1234C','AHMA12345B','24AAAPL1234C1Z5');
insert into project_job_roles(project_id,trade_id,target,theory_hours,practical_hours,ojt_hours,ojt_paid,rate_per_hour,holiday_days)
 select p.id,(select id from trades limit 1),100,40,160,100,false,30,4 from projects p;
insert into project_residential_rates(project_id,category,location,rate_per_day) select id,'Category 1','Ahmedabad',375 from projects;
insert into project_tranches(project_id,seq,name,percent,component,milestone,offset_days)
 select id,1,'Tranche 1',30,'training','Batch start date',10 from projects
 union all select id,2,'Tranche 2',30,'training','Certification date',0 from projects
 union all select id,3,'Tranche 3',40,'training','Handholding submission date',7 from projects
 union all select id,1,'Residential 1',100,'residential','Batch start date',10 from projects;
insert into project_tps(project_id,tp_id,mapped_by) select p.id,(select id from training_partners limit 1),'00000000-0000-0000-0000-0000000000d2' from projects p;
insert into project_states(project_id,state_id,target) select id,(select id from states where code='GJ'),100 from projects;
insert into tc_projects(tc_id,project_id) select (select id from training_centres limit 1), id from projects;
insert into tc_job_roles(tc_id,job_role_id,payout_per_candidate) select (select id from training_centres limit 1), (select id from project_job_roles limit 1), 4000;
insert into user_scopes(user_id,role_code,scope_type,scope_id) values
 ('00000000-0000-0000-0000-0000000000d1','TC_CM','tc',(select id from training_centres limit 1)),
 ('00000000-0000-0000-0000-0000000000d2','ZONE_COMMANDER','zone',(select id from zones where code='Z1')),
 ('00000000-0000-0000-0000-0000000000d3','ZONE_COMMANDER','zone',(select id from zones where code='Z1')),
 ('00000000-0000-0000-0000-0000000000d4','ACCOUNTS','global',null),
 ('00000000-0000-0000-0000-0000000000d5','HO_ADMIN','global',null),
 ('00000000-0000-0000-0000-0000000000d6','ZONE_COMMANDER','zone',(select id from zones where code='Z2'));
select id as pid from projects limit 1 \gset
select id as jid from project_job_roles limit 1 \gset
select id as tcid from training_centres limit 1 \gset
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u, false); end $$;
set role authenticated;

\echo '--- TC manager creates a batch: 30 candidates, 15 residential, started 40 days ago, ended 10 days ago (expect ok)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into batches(project_id,tc_id,job_role_id,candidates,residential_candidates,start_date,end_date)
 values (:'pid',:'tcid',:'jid',30,15,current_date-40,current_date-10) returning code;
\echo '--- invoice schedule: 3 bills. Tranche 1 + Residential 1 is ONE bill: training 54000 + residential 236250 = 290250, due start+10 = -30 days; T2/T3 no date'
reset role;
select bill_no,tranche_name,training_amount,residential_amount,amount,due_date-current_date as due_in_days,status from batch_invoices order by bill_no;
\echo '--- due notifications: the Z1 AVPs get 1 each (one bill is due); AVP2 (Z2) none; TC none'
select u.email, count(*) from notifications n join auth.users u on u.id=n.user_id where n.kind='billing_due' group by u.email order by 1;
set role authenticated;

\echo '--- TC manager cannot see invoices (expect 0) and cannot approve (expect 0 rows)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select 'tc sees invoices', count(*) from batch_invoices;
update batch_invoices set status='sent_to_accounts';
\echo '--- visibility: avp 3, avp2 0, avp1b 3, acc 3'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2'); select 'avp', count(*) from batch_invoices;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d6'); select 'avp2', count(*) from batch_invoices;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3'); select 'avp1b', count(*) from batch_invoices;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4'); select 'acc', count(*) from batch_invoices;

\echo '--- approving T2 that is not due yet (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
update batch_invoices set status='sent_to_accounts' where tranche_name like 'Tranche 2%';
\echo '--- department details missing (expect error), then restored'
reset role; set session_replication_role=replica; update projects set billing_tan=null; set session_replication_role=origin; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
update batch_invoices set status='sent_to_accounts' where tranche_name like 'Tranche 1%';
reset role; set session_replication_role=replica; update projects set billing_tan='AHMA12345B'; set session_replication_role=origin; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
\echo '--- AVP approves T1 (expect ok, details copied)'
update batch_invoices set status='sent_to_accounts' where tranche_name like 'Tranche 1%';
select status, bill_dept_name, bill_pan, bill_tan, bill_gst from batch_invoices where tranche_name like 'Tranche 1%';
\echo '--- Accounts notified; the AVP told it was sent (expect 1 and 1)'
reset role;
select 'acc action', count(*) from notifications where kind='accounts_action';
select 'avp info', count(*) from notifications where user_id='00000000-0000-0000-0000-0000000000d2' and message like 'Sent to Accounts%';
set role authenticated;
\echo '--- AVP cannot make the entry (expect error); Accounts without entry details (expect error); Accounts cannot type an invoice number'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
update batch_invoices set status='invoiced', entry_ref='ACC/1', entry_date=current_date, gst_applicable=true where tranche_name like 'Tranche 1%';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
update batch_invoices set status='invoiced' where tranche_name like 'Tranche 1%';
\echo '--- Accounts makes the entry with GST 18 percent: invoice is generated (expect taxable 290250, CGST 26122.50, SGST 26122.50, IGST 0, total 342495, number ICAES/<fy>/00001)'
update batch_invoices set status='invoiced', entry_ref='ACC/2026/0101', entry_date=current_date, gst_applicable=true, gst_rate=18, invoice_no='MY-OWN' where tranche_name like 'Tranche 1%';
select invoice_no, taxable_value, cgst, sgst, igst, total_amount, supplier->>'bank_ifsc' as ifsc from batch_invoices where tranche_name like 'Tranche 1%';
\echo '--- amount cannot be edited (expect error)'
update batch_invoices set amount=1 where tranche_name like 'Tranche 1%';
\echo '--- AVP submits to department (ok), Accounts records receipt (ok)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
update batch_invoices set status='submitted', submitted_on=current_date where tranche_name like 'Tranche 1%';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
update batch_invoices set status='received', received_on=current_date, received_amount=342495 where tranche_name like 'Tranche 1%';
select tranche_name,status,invoice_no,received_amount from batch_invoices where tranche_name like 'Tranche 1%';

\echo '--- TC records the certification date 2 days ago: T2 becomes due (expect due_in_days -2) and AVP flagged'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
update batches set certification_date=current_date-2;
reset role;
select tranche_name, amount, due_date-current_date as due_in_days from batch_invoices where tranche_name like 'Tranche 2%';
select 'billing_due count for avp', count(*) from notifications where kind='billing_due' and user_id='00000000-0000-0000-0000-0000000000d2';
set role authenticated;
\echo '--- batch start moved later: Tranche 1 bill (already received) is unchanged; T2 amount follows candidates 30 -> 20 (expect 36000)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
update batches set candidates=20, residential_candidates=10, start_date=current_date-39;
reset role;
select bill_no, tranche_name, amount, due_date-current_date as due_in_days, status from batch_invoices order by bill_no;
set role authenticated;
\echo '--- residential candidates to 0: pending bills have no residential part (the received Tranche 1 bill is untouched)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
update batches set residential_candidates=0;
reset role; select bill_no, tranche_name, residential_amount, status from batch_invoices order by bill_no; set role authenticated;
\echo '--- batch rules: unmapped job role/other project (expect error), residential at non-offering centre (expect error)'
reset role; update training_centres set offers_residential=false; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
update batches set residential_candidates=5;
\echo '--- candidate count 0 (expect error)'
update batches set candidates=0;

\echo '--- project on hold (revising): batch can still be created and dated (expect ok)'
reset role; set session_replication_role=replica; update projects set status='revising', resume_status='active'; set session_replication_role=origin; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into batches(project_id,tc_id,job_role_id,candidates,residential_candidates,start_date,end_date)
 select project_id,tc_id,job_role_id,10,0,current_date,current_date+20 from batches limit 1;
update batches set certification_date=current_date where candidates=10;
select count(*) as batches_during_hold from batches;

\echo '--- TC setup: second job role + second centre, the AVP (Z1) maps it; TC manager and the AVP of another zone cannot'
reset role; set session_replication_role=replica; update projects set master_target=150; set session_replication_role=origin;
insert into trades(code,name) values ('CARP','Carpenter');
insert into project_job_roles(project_id,trade_id,target,theory_hours,practical_hours,ojt_hours,ojt_paid,rate_per_hour,holiday_days)
 select id,(select id from trades where code='CARP'),50,40,160,0,false,30,0 from projects;
insert into training_centres(code,name,tp_id,state_id,location,offers_residential,washroom_boys,washroom_girls,cap_boys_non_residential,cap_girls_non_residential,cap_boys_residential,cap_girls_residential)
 select 'TC2','Mehsana Centre',(select id from training_partners limit 1),(select id from states where code='GJ'),'Mehsana',false,1,1,20,15,9,9;
\echo '--- washrooms are mandatory (expect error)'
insert into training_centres(code,name,tp_id,state_id,washroom_boys,washroom_girls) select 'TCX','No washroom',(select id from training_partners limit 1),(select id from states where code='GJ'),1,0;
select id as tc2 from training_centres where code='TC2' \gset
select id as jid2 from project_job_roles where target=50 \gset
select 'capacity of TC2 (expect 35: residential zeroed because it does not offer it)', capacity from training_centres where code='TC2';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
insert into tc_projects(tc_id,project_id) select (select id from training_centres where code='TC2'), id from projects;
insert into tc_job_roles(tc_id,job_role_id,payout_per_candidate) select (select id from training_centres where code='TC2'), id, 3500 from project_job_roles where target=50;
select 'TC2 mapped', (select count(*) from tc_projects), (select count(*) from tc_job_roles);
\echo '--- job role of a project the centre is not mapped to / state not in project (expect errors)'
reset role;
insert into training_centres(code,name,tp_id,state_id,washroom_boys,washroom_girls) select 'TC3','Pune Centre',(select id from training_partners limit 1),(select id from states where code='MH'),1,1;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
insert into tc_projects(tc_id,project_id) select (select id from training_centres where code='TC3'), id from projects;
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d6');
insert into tc_projects(tc_id,project_id) select (select id from training_centres where code='TC3'), id from projects;
insert into tc_job_roles(tc_id,job_role_id,payout_per_candidate) select (select id from training_centres where code='TC3'), id, 1 from project_job_roles limit 1;
\echo '--- TC manager cannot change the centre job roles (expect 0 rows / error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
delete from tc_job_roles;
select 'tc_job_roles still (expect 1 at TC1 + 0)', count(*) from tc_job_roles;
\echo '--- batch at TC2 for the job role it was not given (expect error); at the first centre for its mapped role ok'
reset role; reset role;
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
insert into batches(project_id,tc_id,job_role_id,candidates,residential_candidates,start_date,end_date) values (:'pid',:'tc2',:'jid',5,0,current_date,current_date+10);
insert into batches(project_id,tc_id,job_role_id,candidates,residential_candidates,start_date,end_date) values (:'pid',:'tc2',:'jid2',5,0,current_date,current_date+10);
select 'batches at TC2', count(*) from batches where tc_id=:'tc2';


\echo '--- payout: automatic from the project, editable by the AVP'
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
delete from tc_job_roles where tc_id=(select id from training_centres where code='TC2');
insert into tc_job_roles(tc_id,job_role_id) select (select id from training_centres where code='TC2'), id from project_job_roles limit 1;  -- allowed: payout defaults to the project cost
select 'default payout = project cost per candidate', payout_per_candidate, payout_default, (select cost_per_candidate from project_job_roles limit 1) from tc_job_roles where tc_id=(select id from training_centres where code='TC2');
select 'schedule (expect 30/30/40 of the payout)', seq, tranche_name, percent, payout_per_candidate_tranche from tc_payout_schedule where tc_id=(select id from training_centres where code='TC2') order by seq;
update tc_job_roles set payout_per_candidate=5000 where tc_id=(select id from training_centres where code='TC2');
select 'edited', payout_per_candidate, payout_default from tc_job_roles where tc_id=(select id from training_centres where code='TC2');
update tc_job_roles set payout_default=1 where tc_id=(select id from training_centres where code='TC2');
select 'default cannot be changed (expect 5000/6000 unchanged)', payout_default from tc_job_roles where tc_id=(select id from training_centres where code='TC2');
update tc_job_roles set payout_per_candidate=0 where tc_id=(select id from training_centres where code='TC2');  -- expect error
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
update tc_job_roles set payout_per_candidate=1;  -- TC manager: expect 0 rows
select 'tc manager cannot edit', count(*) from tc_job_roles where payout_per_candidate=1;
\echo '--- centre documents: AVP of the zone adds, TC manager cannot'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
insert into tc_documents(tc_id,doc_type,file_name,storage_path) select id,'rent_agreement','rent.pdf',id||'/rent.pdf' from training_centres where code='TC2';
select 'docs', count(*) from tc_documents;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d6');
select 'docs seen by other-zone AVP (expect 0)', count(*) from tc_documents;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into tc_documents(tc_id,doc_type,file_name,storage_path) select id,'other','x.pdf',id||'/x.pdf' from training_centres where code='TC2';  -- expect error
