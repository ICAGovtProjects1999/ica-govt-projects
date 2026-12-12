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

When a migration adds a table, add its `audit_row` trigger line in the same migration.

## Tests

`tests/` holds a local Postgres smoke test: `local_auth_stub.sql` fakes Supabase's `auth` schema, then
`rls_smoke_test.sql` checks that each role sees only its scope, project approval follows maker-checker, and the
audit log cannot be edited. Run it on a scratch database only, after applying 001 to 005. `rls_tenders_test.sql` checks the tender rules after 006.
