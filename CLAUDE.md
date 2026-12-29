# Train With Panda portal

Read this first. Details are in [docs/DEPLOY.md](docs/DEPLOY.md) (setup, releases, every feature's steps)
and [docs/CONTINUE.md](docs/CONTINUE.md) (where the work stands). Don't repeat them here.

## What it is

- The coaching portal: one coach and their clients. Plans, check-ins, photos, chat, intake, health log. English and Arabic.
- The page is plain JavaScript with no framework, published on Cloudflare Pages. The backend is Supabase:
  Postgres, Auth, Storage and Edge Functions.
- The public website is a separate Laravel project, not in this repo. Its server sends signed (HMAC) requests to the
  Edge Function `panda-signup`: create a client after payment, resend the setup link, ask for a password reset, and
  fetch the numbers for the coach's daily email.
- The website sends the emails. The portal sends none.

## Folders

- `src/`: the page. `js/`, `css/` and `data/` run in the order of their `manifest.json`; don't reorder or reformat them.
  `src/js/README.md` says what each file does. `src/pwa/` holds the service worker.
- `supabase/migrations/`: the database, in order. `supabase/functions/`: the Edge Functions.
- `database/`: the migration list, the one-file install, and notes on every migration.
- `scripts/`: build, checks and `target.mjs`, the guard between dev and production.
- `tests/`: the full suite starts at `tests/verify.cjs`.
- `public/`, `standalone/`, `release.json` and `deployment-config.json` are generated. Never edit them.

## Commands

- `npm ci`, and once `npm install` inside `tests/`.
- `npm test`: the full suite, on an in-memory database. It rewrites `docs/VERIFICATION.json`. The layout check
  (`tests/layout.cjs`) opens the coach pages in headless Chrome or Edge, so one of them must be installed.
- `npm run build`, then `npm run check`: build `public/` and check it.
- `npm run manifest`: refresh `MANIFEST.json` and `MANIFEST.sha256` after adding or changing any file, before the commit.
- `npm run media:thumbs`: after adding or changing a photograph.
- `npm run db:push:dev`, then `npm run deploy:dev`: release to dev, database first.

## Dev and production

- They are separate Supabase and Cloudflare Pages projects.
- Dev: scripts ending in `:dev`, settings in `.env.local`, `PANDA_ENV=dev`.
- Production: scripts ending in `:prod`, settings in `.env.production`, `PANDA_ENV=prod`.
- `scripts/target.mjs` stops if the settings file and the command don't match.
- **Only the owner runs `:prod` commands.** Never run one. Say which are needed, in which order, and stop.
- Don't go around the guard with plain `supabase` or `wrangler` commands that write.
- Production holds real clients. Never create test clients there.

## How to work

1. Branch from an up-to-date `main`. One feature at a time.
2. Build it with tests.
3. Run the full suite, the build and the check.
4. Stop and report in short, simple points: what changed, what was tested, what is still open.

Don't merge to `main` or start the next feature until the owner says so.

## Database

- Every change is a new migration with the next number. Never edit a migration that production already has.
- With each migration, update `database/MIGRATION-ORDER.txt`, `database/FRESH-INSTALL.sql`, `database/README.md`, and the
  migration counts in `docs/DEPLOY.md`, `database/README.md` and `tests/verify.cjs`.
- Turn on RLS for every new table. All tables in `public` have it. The older tables in `panda_private` don't: there,
  access is revoked from every API role instead. New ones get both.
- In policies write `(select auth.uid())`. Give every foreign key an index.

## Privacy and secrets

- No health data in alerts, emails or logs. Alerts use fixed, general wording.
- The coach's private notes never reach a client's browser: hiding them on the page is not enough. They are stored in
  records or tables that RLS keeps from clients. `tests/client-privacy.cjs` and `tests/health-log.cjs` check this.
- Never print, commit or screenshot secrets or `.env` files. To check a setting, say only its name and whether it is set.
- Never delete users in the Supabase dashboard: it deletes their invoices too.
  The coach uses "Delete client and all data" in the portal.

## Text and speed

- Every new text needs English and Arabic. New Arabic is a DRAFT until a native speaker has checked it: mark it DRAFT in
  the code and list it in `docs/DEPLOY.md`.
- Keep Home fast. A feature loads its own data when its page opens, not on Home (the health log does this).
- The service worker only shows notifications and opens pages. It never caches or fetches; `npm run check` stops a build
  that does.
