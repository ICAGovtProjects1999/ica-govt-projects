# ica-govt-projects

Project management system for ICA's government skill development projects: tender to project closure, with
roles, documents, MIS, dashboards and delay flags. Runs as its own app and is later embedded in ICA Genie as the
"Government Projects" section. Pilot scheme: PM Vishwakarma.

- Stack: React + Vite, Supabase (ap-south-1), Cloudflare Pages (production branch `main`)
- Design: see the design document (14 roles, 14 process stages, six build phases)
- Database migrations: `database/` (run in numbered order)
- Login: Supabase Auth (email and password) for now; Genie sign-in replaces it at integration. Roles and scopes stay.

## Phase 1 (foundation) contents

- `database/001` to `005`: roles, profiles, user scopes, master data, TP / TC / project structure, project
  maker-checker approval, append-only audit log, seeded roles, schemes and states. Row-level security on every table.
- App: login, role-aware menu, master data viewer, users viewer. Other modules show a "coming in Phase N" page.

## Develop
```
npm install
npm run dev
npm run build
npm run lint
```
Copy `.env.example` to `.env` for local values. Never commit `.env`.

`VITE_DEV_IDENTITY=true` shows a role picker on the login page to preview menus without Supabase. It works only in
`npm run dev`, never in a production build.

## First-time Supabase setup

1. Run `database/001` to `005` in the Supabase SQL editor, in order.
2. In Authentication, create the first user. A profile row is created automatically.
3. Make that user Head - Govt Projects (SQL editor, as the project owner):
   ```sql
   insert into public.user_scopes (user_id, role_code, scope_type)
   select id, 'HO_ADMIN', 'global' from public.profiles where email = 'you@example.com';
   ```
4. Sign in to the app. Create zones and assign states to zones, then add users and scopes.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Cloudflare Pages (public values only).

Zones are not seeded: ICA decides which states belong to which zone.
