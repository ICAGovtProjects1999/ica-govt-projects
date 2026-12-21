\set ON_ERROR_STOP off
grant usage on schema public, app, auth to authenticated;
grant all on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema app to authenticated;
grant execute on all functions in schema public to authenticated;
-- Run after 001-006 on a scratch database (see README). Users: bd, avp (zone 1), avp2 (zone 2), acc, admin, mgmt, audit.
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000b1','bd@x'),('00000000-0000-0000-0000-0000000000b2','avp@x'),
 ('00000000-0000-0000-0000-0000000000b3','avp2@x'),('00000000-0000-0000-0000-0000000000b4','acc@x'),
 ('00000000-0000-0000-0000-0000000000b5','admin@x'),('00000000-0000-0000-0000-0000000000b6','mgmt@x'),
 ('00000000-0000-0000-0000-0000000000b7','audit@x'),('00000000-0000-0000-0000-0000000000b8','pay@x');
insert into user_scopes(user_id,role_code,scope_type,scope_id) values
 ('00000000-0000-0000-0000-0000000000b1','BD','global',null),
 ('00000000-0000-0000-0000-0000000000b2','ZONE_COMMANDER','zone',(select id from zones where code='Z1')),
 ('00000000-0000-0000-0000-0000000000b3','ZONE_COMMANDER','zone',(select id from zones where code='Z2')),
 ('00000000-0000-0000-0000-0000000000b4','ACCOUNTS','global',null),
 ('00000000-0000-0000-0000-0000000000b5','HO_ADMIN','global',null),
 ('00000000-0000-0000-0000-0000000000b6','MANAGEMENT','global',null),
 ('00000000-0000-0000-0000-0000000000b7','AUDIT','global',null),
 ('00000000-0000-0000-0000-0000000000b8','PAYMENT','global',null);
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u, false); end $$;
set role authenticated;

\echo '--- BD enters 3 tenders: KA, GJ, pan-India (expect ok)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into tenders(tender_ref,title,department,state_id) values
 ('T1','KA tender','KSDC',(select id from states where code='KA')),
 ('T2','GJ tender','GSDM',(select id from states where code='GJ')),
 ('T3','Pan India','NSDC',null);
\echo '--- duplicate tender ref in same dept (expect error)'
insert into tenders(tender_ref,title,department) values ('T1','dup','KSDC');
\echo '--- Head - Govt Projects is view-only: cannot create (expect error), cannot edit or decide (expect 0 rows)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b5');
insert into tenders(tender_ref,title,department) values ('TA','admin','D');
update tenders set notes='admin note' where tender_ref='T3';
update tenders set status='go' where tender_ref='T3';
select 'admin sees tenders', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into tenders(tender_ref,title,department,pbg_percent,pbg_amount) values ('T4','pbg pct','D4',3,30000);
insert into tenders(tender_ref,title,department,pbg_percent) values ('T5','bad pct','D5',150);  -- expect error
\echo '--- BD cannot insert as won (expect error)'
insert into tenders(tender_ref,title,department,status) values ('T9','x','D','won');

\echo '--- visibility (expect bd 3, avp(Z1) 3 (KA, GJ, pan-India), avp2(Z2) 0, acc 3, mgmt 3, audit 0)'
select 'bd', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2'); select 'avp', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3'); select 'avp2', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4'); select 'acc', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b6'); select 'mgmt', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b7'); select 'audit', count(*) from tenders;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b8'); select 'payment', count(*) from tenders;
\echo '--- Payment team cannot change tenders (expect 0 rows)'
update tenders set title='x';
insert into tenders(tender_ref,title,department) values ('TP','p','D');  -- expect error

\echo '--- AVP of Z2 cannot see or decide the pan-India tender (expect 0 rows), AVP of Z1 can'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
update tenders set status='go' where tender_ref='T3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update tenders set status='go' where tender_ref='T3';
\echo '--- BD cannot take the decision (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
update tenders set status='go' where tender_ref='T1';
\echo '--- Accounts cannot update tenders (expect 0 rows)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
update tenders set title='hack' where tender_ref='T1';
\echo '--- AVP2 cannot decide a KA tender (expect 0 rows)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
update tenders set status='go' where tender_ref='T1';
\echo '--- AVP cannot edit tender details (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update tenders set title='changed', status='go' where tender_ref='T1';
\echo '--- AVP decides go (expect ok, decided_by set)'
update tenders set status='go', decision_note='good fit' where tender_ref='T1';
select 'T1', status, decided_by is not null as has_decider from tenders where tender_ref='T1';
\echo '--- AVP changes the decision: go -> no_go -> go (expect ok), decision stays flexible'
update tenders set status='no_go', decision_note='changed mind' where tender_ref='T1';
select 'T1 now', status from tenders where tender_ref='T1';
update tenders set status='go', decision_note='back on' where tender_ref='T1';
select 'T1 now', status from tenders where tender_ref='T1';
\echo '--- AVP raises fee, EMD and PBG requests together (expect ok)'
insert into tender_payment_requests(tender_id,kind,amount,instrument,payee_name,payee_department,payment_link) select id,'pbg',300000,'Bank guarantee','KSDC','Skill dept','' from tenders where tender_ref='T1';
insert into tender_payment_requests(tender_id,kind,amount) select id,'emd',50000 from tenders where tender_ref='T1';
insert into tender_payment_requests(tender_id,kind,amount) select id,'tender_fee',1000 from tenders where tender_ref='T1';
\echo '--- AVP cannot change request status (expect 0 rows)'
update tender_payment_requests set status='entered' where kind='emd';
\echo '--- Submit blocked while requests open (expect error)'
update tenders set status='submitted' where tender_ref='T1';
\echo '--- Accounts: entry without reference (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
update tender_payment_requests set status='entered' where kind='emd';
\echo '--- Accounts cannot mark paid (expect error: only Payment pays)'
update tender_payment_requests set status='paid', paid_on=current_date, reference_no='U', proof_path='x' where kind='emd';
\echo '--- Accounts changes amount (expect error)'
update tender_payment_requests set amount=1 where kind='emd';
\echo '--- Accounts enters EMD and PBG, fee not required (expect ok)'
update tender_payment_requests set status='entered', entry_ref='ACC-1' where kind in ('emd','pbg');
\echo '--- AVP can switch to no_go at any time, even after Accounts acted (expect ok), then back to go'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update tenders set status='no_go' where tender_ref='T1';
update tenders set status='go' where tender_ref='T1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
update tender_payment_requests set status='not_required' where kind='tender_fee';
\echo '--- Submit still blocked: EMD entered but not paid (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update tenders set status='submitted' where tender_ref='T1';
\echo '--- Payment: paid without proof (expect error), then with proof (expect ok)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b8');
update tender_payment_requests set status='paid', paid_on=current_date where kind='emd';
update tender_payment_requests set status='paid', paid_on=current_date, reference_no='UTR1', proof_path='x/proof.pdf' where kind in ('emd','pbg');
\echo '--- Payment cannot pay an item Accounts marked not required (expect error)'
update tender_payment_requests set status='paid', paid_on=current_date, reference_no='U2', proof_path='y' where kind='tender_fee';
select kind, status, entered_by is not null as entered, paid_by is not null as paid from tender_payment_requests order by kind;
\echo '--- AVP submits (expect ok); decision can still change after submission; PBG request after submission is accepted'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update tenders set status='submitted' where tender_ref='T1';
update tenders set status='no_go' where tender_ref='T1';
select 'after no bid', status, submitted_at is null as cleared from tenders where tender_ref='T1';
update tenders set status='go' where tender_ref='T1';
update tenders set status='submitted' where tender_ref='T1';
insert into tender_payment_requests(tender_id,kind,amount) select id,'pbg',1 from tenders where tender_ref='T1';  -- pbg already exists: expect duplicate error
insert into tender_payment_requests(tender_id,kind,amount) select id,'pbg',1 from tenders where tender_ref='T2';  -- T2 not in go/submitted/won: expect error
\echo '--- PBG requested after the bid is submitted (T3: submit with no requests, then request PBG: expect ok)'
update tenders set status='submitted' where tender_ref='T3';
insert into tender_payment_requests(tender_id,kind,amount) select id,'pbg',50000 from tenders where tender_ref='T3';
select 'T3', t.status, r.kind, r.status from tenders t join tender_payment_requests r on r.tender_id=t.id where t.tender_ref='T3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
update tenders set status='won' where tender_ref='T1';
select 'T1', status, submitted_at is not null as submitted from tenders where tender_ref='T1';
\echo '--- Won tender is locked (expect error); admin cannot change it either (expect 0 rows)'
update tenders set title='late edit' where tender_ref='T1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b5');
update tenders set outcome_note='admin note' where tender_ref='T1';  -- expect UPDATE 0
\echo '--- Mgmt cannot insert tenders or requests (expect error)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b6');
insert into tenders(tender_ref,title,department) values ('T8','m','D');
\echo '--- list_avps: BD sees 2, mgmt sees 0'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1'); select 'bd list', count(*) from public.list_avps();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b6'); select 'mgmt list', count(*) from public.list_avps();
\echo '--- audit rows written for tenders (admin)'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b5');
select table_name, count(*) from audit_log where table_name like 'tender%' group by 1 order by 1;

\echo '--- notifications: who was told (expect AVP, Accounts and Payment each got action items)'
reset role;
select p.email, n.kind, left(n.message, 70) as message from notifications n join profiles p on p.id=n.user_id where n.kind in ('decision_needed','accounts_action','payment_action') order by n.created_at, 1 limit 12;
select 'total notifications', count(*) from notifications;
select 'avp2 (Z2) got pan-India decision notice (expect 0)', count(*) from notifications n join profiles p on p.id=n.user_id where p.email='avp2@x' and n.message like '%Pan India%';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b8');
select 'payment sees own notifications only', count(*), bool_and(kind='payment_action') from notifications;
update notifications set read_at=now();
update notifications set message='x';  -- expect error
