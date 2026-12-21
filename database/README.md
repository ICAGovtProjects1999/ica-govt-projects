# database/

Every schema change is a numbered `.sql` file here, e.g. `001_init.sql`, `002_add_batches.sql`.

Rules:
- RLS is enabled on every table, in the same migration that creates it.
- Internal bookkeeping tables get RLS with no policy (service role only).
- Never put keys, tokens or service-role secrets in this repo.
- Add a comment at the top of each file saying why the change was made.

## Current migrations

| File | Adds |
| --- | --- |
| 001_roles_and_users.sql | roles, profiles (auto-created from Auth), user_scopes, permission helper functions |
| 002_master_data.sql | zones, states, districts, trades, schemes |
| 003_org_structure.sql | training partners, centres, projects, project states and TPs, scope functions, project approval rule |
| 004_audit_log.sql | append-only audit log and triggers on every table above |
| 005_seed_roles_and_master_data.sql | 14 roles, 5 schemes, 36 states and UTs (7 pilot states flagged) |
| 006_tenders.sql | tenders, tender fee / EMD / PBG requests, tender documents, go / no-bid and submit rules |
| 007_tender_storage.sql | private `tender-docs` file bucket and its access rules (Supabase only) |
| 009_notifications.sql | notifications for the AVP, Accounts, Payment team and BD when work moves to them (run after 008) |
| 008_zones.sql | three zones with their states and union territories; pan-India tenders decided by Zone 1's AVP |
| 010_projects.sql | project from a won tender, generated code, master target split (state, district, job role, gender, caste, BPL/APL), job roles with hours and cost per candidate, payment tranches (training and residential) tied to payment milestone events with days-after offsets, residential / non-residential / both with training days and rates by location, TC residential option, a cap so no split passes the master target, documents, completeness check before submit, approve / return rules, editing after approval and closure, notifications (run after 009) |
| 011_project_storage.sql | private `project-docs` file bucket (Supabase only) |
| 012_batches.sql | centre location, department billing details on the project, batches with the five milestone dates and residential candidate count, rules tying batch to project, mapped TP, centre and job role |
| 013_billing.sql | per-batch invoices from the project tranches, due dates from milestone dates, one bill per milestone combining training and residential, due flags to the AVP of the zone, approval, send to Accounts with department details, Accounts accounting entry (GST or non-GST) which makes the system generate the invoice (number per ICA entity and financial year, CGST/SGST or IGST, supplier bank details), submit, receipt; `app.billing_due_scan()` |
| 015_project_reapproval.sql | changes to an approved or closed project: AVP starts an edit (project on hold), submits the changes, Head - Govt Projects approves or returns them; nobody else edits meanwhile; batches continue during the hold (run after 013) |
| 016_tc_setup.sql | centre created by the AVP of the zone, capacity (boys / girls, residential / non-residential), mandatory washrooms, active or closed, tools, infrastructure, NSDC TC ID; centre mapped to projects and to the job roles it runs; batches allowed only for mapped centre and job role (run after 013, 015) |
| 017_tc_docs_payout.sql | centre documents (rent agreement, electricity bill, drawing, others); payout per candidate for each job role a centre runs, automatic at set-up and split over the project's training tranches (view `tc_payout_schedule`); automatic from the project cost per candidate, editable by the AVP (run after 016) |
| 018_tc_storage.sql | private `tc-docs` bucket for centre documents (Supabase only) |

When a migration adds a table, add its `audit_row` trigger line in the same migration.

## Tests

`tests/` holds a local Postgres smoke test: `local_auth_stub.sql` fakes Supabase's `auth` schema, then
`rls_smoke_test.sql` checks that each role sees only its scope, project approval follows maker-checker, and the
audit log cannot be edited. Run it on a scratch database only, after applying 001 to 005 (before 008, which seeds the real zones). `rls_tenders_test.sql` checks the tender and zone rules after 006 and 008. `rls_projects_test.sql` checks the project rules after 010 (it also needs 008 and 009).
`rls_billing_test.sql` checks batches and the billing flow after 012 and 013 (also needs 008 to 010).

Billing due scan: once on Supabase, run `select cron.schedule('billing-due-scan','30 2 * * *','select app.billing_due_scan()');` (needs the pg_cron extension). Flags also appear whenever a milestone date is saved.
