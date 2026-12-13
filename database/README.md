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

When a migration adds a table, add its `audit_row` trigger line in the same migration.

## Tests

`tests/` holds a local Postgres smoke test: `local_auth_stub.sql` fakes Supabase's `auth` schema, then
`rls_smoke_test.sql` checks that each role sees only its scope, project approval follows maker-checker, and the
audit log cannot be edited. Run it on a scratch database only, after applying 001 to 005 (before 008, which seeds the real zones). `rls_tenders_test.sql` checks the tender and zone rules after 006 and 008. `rls_projects_test.sql` checks the project rules after 010 (it also needs 008 and 009).
