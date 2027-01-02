# Gradus

A private workout and meal tracker for iPhone and PC. It works offline: everything is saved on the device first, then synced to Supabase.

- `src/db.ts`: on-device storage
- `src/sync.ts`: two-way sync, where the latest edit wins
- `supabase/migrations`: database tables and privacy rules
- `npm test`: runs the sync and privacy tests against a real Postgres
- `npm run dev`: runs the app locally

No personal data is in this repository. The key in `.env` is Supabase's publishable key, which is meant to be public.

## Adding a friend

In Supabase, go to Authentication, Users, Add user, Create new user. Type their email and a starting password, and keep "Auto Confirm User" on. Send them the app's address and that password; they can change it in Settings. Everyone sees only their own data.

## Shared foods

Foods people send in wait until a reviewer approves them (Food tab, "foods to review"). Reviewers are rows in the `admins` table, which the app can read only through `is_admin()` and nobody can change from the app.
