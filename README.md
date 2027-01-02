# Gradus

A private workout and meal tracker for iPhone and PC. It works offline: everything is saved on the device first, then synced to Supabase.

- `src/db.ts`: on-device storage
- `src/sync.ts`: two-way sync, where the latest edit wins. Settings are merged one by one, so two devices changing different settings keep both
- `supabase/migrations`: database tables and privacy rules
- `npm test`: runs the sync and privacy tests against a real Postgres
- `npm run dev`: runs the app locally

No personal data is in this repository. The key in `.env` is Supabase's publishable key, which is meant to be public.

## Adding a friend

In Supabase, go to Authentication, Users, Add user, Create new user. Type their email and a starting password, and keep "Auto Confirm User" on. Send them the app's address and that password; they can change it in Settings. Everyone sees only their own data.

## Shared foods

Foods people send in wait until a reviewer approves them (Food tab, "foods to review"). Reviewers are rows in the `admins` table, which the app can read only through `is_admin()` and nobody can change from the app.

## Backups

Every night the database copies all tables into the `backup` schema, which the app can't reach. It keeps 14 days and 8 Sundays. To put one person back as they were on a day, run this in Supabase's SQL editor: `select backup.restore_person('2027-01-31', 'their user id');` Things they added since stay. These copies live in the same project, so they don't help if the whole project is lost.

## Foods from barcodes

Product data comes from [Open Food Facts](https://world.openfoodfacts.org) under the Open Database License. Gradus keeps those foods in each person's own list and never copies them to the shared list.

## Passwords and reset emails

- A reset sends a one-time code, not a link. Mail scanners can't use it up, and people stay inside the installed app.
- The answer is the same whether or not an email has an account. Entering a code only leads to choosing a new password, and saving it ends every login.
- New passwords need 15 characters and are checked against known leaks. Only the first 5 characters of the hash are sent to [Pwned Passwords](https://haveibeenpwned.com/Passwords).
- These rules run in the app. Set the same ones in Supabase, which is what enforces them: minimum length 15, code length 8, code lifetime 3600 seconds (invites use the same setting, so much shorter would break them), current password required for changes, and the "password changed" email on.
- Send auth emails through a mail service on our own domain with SPF, DKIM and DMARC, using a key that can only send from that domain. Keep link and open tracking off.
