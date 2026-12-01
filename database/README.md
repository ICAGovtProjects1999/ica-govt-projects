# database/

Every schema change is a numbered `.sql` file here, e.g. `001_init.sql`, `002_add_batches.sql`.

Rules:
- RLS is enabled on every table, in the same migration that creates it.
- Internal bookkeeping tables get RLS with no policy (service role only).
- Never put keys, tokens or service-role secrets in this repo.
- Add a comment at the top of each file saying why the change was made.
