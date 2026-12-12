\set ON_ERROR_STOP off
-- setup as superuser
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','admin@x'),
 ('00000000-0000-0000-0000-00000000000b','zone@x'),
 ('00000000-0000-0000-0000-00000000000c','state@x'),
 ('00000000-0000-0000-0000-00000000000d','cm@x'),
 ('00000000-0000-0000-0000-00000000000e','tpmis@x'),
 ('00000000-0000-0000-0000-00000000000f','mgmt@x');
insert into zones(id,code,name) values ('11111111-1111-1111-1111-111111111111','Z1','Zone 1'),('22222222-2222-2222-2222-222222222222','Z2','Zone 2');
update states set zone_id='11111111-1111-1111-1111-111111111111' where code='KA';
update states set zone_id='22222222-2222-2222-2222-222222222222' where code='GJ';
insert into training_partners(id,name) values ('aaaaaaaa-0000-0000-0000-000000000001','TP1'),('aaaaaaaa-0000-0000-0000-000000000002','TP2');
insert into training_centres(id,code,name,tp_id,state_id) values
 ('cccccccc-0000-0000-0000-000000000001','TC1','Centre 1','aaaaaaaa-0000-0000-0000-000000000001',(select id from states where code='KA')),
 ('cccccccc-0000-0000-0000-000000000002','TC2','Centre 2','aaaaaaaa-0000-0000-0000-000000000002',(select id from states where code='GJ'));
insert into user_scopes(user_id,role_code,scope_type,scope_id) values
 ('00000000-0000-0000-0000-00000000000a','HO_ADMIN','global',null),
 ('00000000-0000-0000-0000-00000000000b','ZONE_COMMANDER','zone','11111111-1111-1111-1111-111111111111'),
 ('00000000-0000-0000-0000-00000000000c','STATE_COORDINATOR','state',(select id from states where code='KA')),
 ('00000000-0000-0000-0000-00000000000d','TC_CM','tc','cccccccc-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-00000000000e','TP_MIS','tp','aaaaaaaa-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-00000000000f','MANAGEMENT','global',null);
\echo '--- scope/role mismatch must fail:'
insert into user_scopes(user_id,role_code,scope_type,scope_id) values ('00000000-0000-0000-0000-00000000000c','STATE_COORDINATOR','global',null);

create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u, false); end $$;
set role authenticated;

\echo '--- TCs visible per user (expect: admin 2, zone 1, state 1, cm 1, tpmis 1, mgmt 2)'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); select 'admin', count(*) from training_centres;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b'); select 'zone', count(*), min(code) from training_centres;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c'); select 'state', count(*), min(code) from training_centres;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d'); select 'cm', count(*), min(code) from training_centres;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e'); select 'tpmis', count(*), min(code) from training_centres; select 'tpmis tps', count(*) from training_partners;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f'); select 'mgmt', count(*) from training_centres;

\echo '--- write checks'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into training_partners(name) values ('x');                       -- state coord cannot create TP: expect error
insert into training_centres(code,name,tp_id,state_id) values ('TC9','c9','aaaaaaaa-0000-0000-0000-000000000001',(select id from states where code='KA'));  -- allowed
insert into training_centres(code,name,tp_id,state_id) values ('TC8','c8','aaaaaaaa-0000-0000-0000-000000000002',(select id from states where code='GJ'));  -- other state: expect error
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
insert into training_partners(name) values ('y');                       -- mgmt read-only: expect error
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select 'cm audit rows visible', count(*) from audit_log;                -- expect 0

\echo '--- project maker-checker'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into projects(scheme_id,code,name,status) values ((select id from schemes where code='PMV'),'P1','PMV test','pending_approval');
select 'zone sees own project', count(*) from projects;
update projects set status='active' where code='P1';                    -- zone cannot approve: expect 0 rows / error
select 'status after zone try', status from projects;
insert into project_tps(project_id,tp_id) values ((select id from projects where code='P1'),'aaaaaaaa-0000-0000-0000-000000000001');  -- zone maps TP: allowed
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update projects set status='active' where code='P1';                    -- admin approves another user's project
select 'after admin approve', status, approved_by is not null as has_approver from projects;
insert into projects(scheme_id,code,name,status,created_by) values ((select id from schemes where code='PMV'),'P2','admin made','pending_approval','00000000-0000-0000-0000-00000000000a');
update projects set status='active' where code='P2';                    -- admin approving own: expect error
select 'admin audit rows', count(*) > 0 from audit_log;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select 'tp_mis sees project via tp map', count(*) from projects;        -- expect 1 (P1)
update audit_log set action='INSERT';                                   -- expect error/0
