# ica-govt-projects

PMV (PM Vishwakarma) monitoring system for ICA Government Projects. Runs as its own app and is later embedded in ICA Genie as the "Government Projects" section.

- Stack: React + Vite, Supabase (ap-south-1), Cloudflare Pages (production branch `main`)
- Database migrations: `database/`
- No login of its own: Genie provides the signed-in user at integration time.
- No Genie data access until integration (see the build guide, Part C).

## Develop
```
npm install
npm run dev
npm run build
```
Copy `.env.example` to `.env` for local values. Never commit `.env`.
