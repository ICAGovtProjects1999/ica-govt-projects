-- 005_seed_roles_and_master_data.sql
-- Why: loads the 14 roles agreed in the design document, the schemes ICA works
-- with, and all Indian states and union territories with the two-letter codes
-- used in ICA codes (for example ICA-PMV-AP-ELURU). The seven PM Vishwakarma
-- pilot states are flagged. Zones are NOT seeded: ICA must decide which states
-- belong to which zone, then HO Admin creates zones and assigns states in the app.
-- Trades and districts are loaded later from ICA's master lists.

insert into public.roles (code, name, scope_type, description) values
  ('HO_ADMIN',          'Head Office / Admin',     'global', 'Creates TPs, TCs and users; approves projects and stage gates; configures templates and flag rules'),
  ('BD',                'BD team',                 'global', 'Identifies tenders, enters tender records, helps the AVP prepare bids'),
  ('ZONE_COMMANDER',    'Zone Commander (AVP)',    'zone',   'Go / no-bid decision, bid submission, project creation, TP mapping, zone oversight'),
  ('STATE_COORDINATOR', 'State coordinator',       'state',  'Monitors TCs in the state; batches, trainer mapping, placement and handholding follow-up'),
  ('TC_CM',             'TC Centre Manager',       'tc',     'Runs the centre; sees every item of the TC'),
  ('TC_ADMIN_MIS',      'TC Admin / MIS',          'tc',     'Trainee, batch, attendance and document records of the TC'),
  ('TC_PLACEMENT',      'TC Placement',            'tc',     'Placement and handholding records of the TC'),
  ('TC_TRAINER',        'TC Trainer',              'tc',     'Attendance and media for own batches'),
  ('TP_MIS',            'TP MIS',                  'tp',     'Consolidated data and reports across the training partner''s TCs'),
  ('TP_PLACEMENT',      'TP Placement',            'tp',     'Placement targets and tracking across the training partner''s TCs'),
  ('AUDIT',             'Audit team',              'global', 'Document and process verification, audit observations'),
  ('ACCOUNTS',          'Accounts team',           'global', 'Tender fee, EMD and PBG records; invoices to the department; receipts'),
  ('PAYMENT',           'Payment team',            'global', 'Vendor, TC and trainer payments'),
  ('MANAGEMENT',        'Management (read-only)',  'global', 'Dashboards, MIS, reports; no edit rights');

insert into public.schemes (code, name) values
  ('PMV',    'PM Vishwakarma'),
  ('DDUGKY', 'DDU-GKY'),
  ('PMKVY',  'PMKVY'),
  ('SANKALP','SANKALP'),
  ('BOCW',   'BOCW');

insert into public.states (code, name, is_pilot) values
  ('AN','Andaman and Nicobar Islands',false),
  ('AP','Andhra Pradesh',true),
  ('AR','Arunachal Pradesh',false),
  ('AS','Assam',false),
  ('BR','Bihar',false),
  ('CH','Chandigarh',false),
  ('CG','Chhattisgarh',false),
  ('DD','Dadra and Nagar Haveli and Daman and Diu',false),
  ('DL','Delhi',false),
  ('GA','Goa',false),
  ('GJ','Gujarat',true),
  ('HR','Haryana',true),
  ('HP','Himachal Pradesh',false),
  ('JK','Jammu and Kashmir',false),
  ('JH','Jharkhand',false),
  ('KA','Karnataka',true),
  ('KL','Kerala',false),
  ('LA','Ladakh',false),
  ('LD','Lakshadweep',false),
  ('MP','Madhya Pradesh',true),
  ('MH','Maharashtra',false),
  ('MN','Manipur',false),
  ('ML','Meghalaya',false),
  ('MZ','Mizoram',false),
  ('NL','Nagaland',false),
  ('OD','Odisha',false),
  ('PY','Puducherry',false),
  ('PB','Punjab',false),
  ('RJ','Rajasthan',true),
  ('SK','Sikkim',false),
  ('TN','Tamil Nadu',false),
  ('TS','Telangana',false),
  ('TR','Tripura',false),
  ('UP','Uttar Pradesh',false),
  ('UK','Uttarakhand',false),
  ('WB','West Bengal',true);
