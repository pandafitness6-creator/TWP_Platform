# Deploy to your own Cloudflare and Supabase accounts

## 0. Two environments: development and production

The portal runs in two completely separate environments. Each has its own Supabase project, its own Cloudflare Pages project and its own settings file:

| | Settings file (gitignored) | Template (tracked) | Scripts |
|---|---|---|---|
| Development | `.env.local` | `.env.example` | `npm run db:push:dev`, `deploy:dev`, `preview:dev`, `configure:dev`, `bootstrap:coach:dev`, `coach:reset:dev`, `media:schedule:dev`, `push:keys:dev`, `push:schedule:dev`, `media:backup:dev`, `test:live:dev` |
| Production | `.env.production` | `.env.production.example` | `npm run db:push:prod`, `deploy:prod`, `preview:prod`, `configure:prod`, `bootstrap:coach:prod`, `coach:reset:prod`, `media:schedule:prod`, `push:keys:prod`, `push:schedule:prod`, `media:backup:prod` |

Every script that writes to a Supabase project or to Cloudflare goes through `scripts/target.mjs`. It loads only that environment's file and stops, doing nothing, when:

- `PANDA_ENV` in the file is not the environment of the script (`dev` in `.env.local`, `prod` in `.env.production`);
- `PANDA_PUBLIC_SUPABASE_URL` is not `https://<PANDA_PROJECT_REF>.supabase.co`;
- the publishable key is a secret key;
- the two files name the same Supabase project or the same Pages project (it reads only those two values from the other file);
- `PANDA_CLOUDFLARE_ACCOUNT_ID` is set but is not a 32-character account id, or (for `deploy:prod` and `preview:prod`) is empty.

The plain scripts (`npm run deploy`, `preview`, `configure`, `bootstrap:coach`, `db:push`, `media:schedule`) have no environment and only say which ones to use. Production steps that write show the project and ask you to type the production project ref. Nothing skips that question. What you typed before it (an Enter while the earlier steps ran, or a second pasted command) is thrown away. An empty answer is asked again, three questions in all; a wrong answer stops. `db:push` with nothing to apply says so and ends without asking.

Every production command that writes to production or publishes (`db:push:prod`, `deploy:prod`, `preview:prod`, `bootstrap:coach:prod`, `coach:reset:prod`, `media:schedule:prod`, `health:on:prod`, `health:off:prod`, `renewals:on:prod`, `renewals:off:prod`, `refunds:on:prod`, `refunds:off:prod`), and `media:backup:prod`, also stops, before asking anything, unless production gets exactly what is on GitHub:

- the checkout is on `main` (not another branch, not a detached commit);
- the working tree is clean: no uncommitted, staged or untracked files (ignored files such as the env files don't count);
- after fetching `origin main`, the local `main` is the same commit as `origin/main`: nothing unpushed and nothing unpulled. If origin can't be fetched, they stop too.

The `:dev` scripts are not checked, so a feature branch can be pushed and deployed to dev. `configure:prod` is not checked either: it only writes the local `deployment-config.json`.

- `db:push:<env>` links the Supabase CLI to that project, reads the link back and stops if it is not that project, lists local and remote migrations, does a dry run, then applies the migrations. After a production push the CLI is unlinked, so a stray plain `supabase db push` cannot reach production.
- `deploy:<env>` writes `deployment-config.json` for that environment, builds and checks `public/`, stops unless the connection baked into `public/index.html` is that environment's (and no secret key or password is in `public/`), deploys the Edge Functions with `--project-ref`, then publishes `public/` to that environment's Pages project.
- `preview:<env>` does the same build and checks and publishes a preview (branch `panda-review`) of that environment's Pages project. It deploys no functions.

The Supabase CLI is a pinned devDependency (`supabase` 2.119.0) and the scripts always use that copy; Wrangler is pinned too. For a CLI command of your own, use the project's copy: `npx supabase …`. Always pass `--project-ref` to commands that accept it.

The settings in each file:

- `PANDA_ENV`: `dev` or `prod`.
- `PANDA_PROJECT_REF`: the project's 20-letter ref.
- `PANDA_PAGES_PROJECT`: the Cloudflare Pages project for this environment.
- `PANDA_CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account that holds that Pages project. Wrangler is always run in this account (it is passed as `CLOUDFLARE_ACCOUNT_ID`, replacing any value in your shell), never in the login's default account, and the account is shown before the production prompt. Required for production, where it is the coach's account; optional for dev. Your Wrangler login must be able to reach it: `npx wrangler whoami` lists the accounts it can.
- `PANDA_PORTAL_URL`: the portal's address in this environment.
- `PANDA_PUBLIC_SUPABASE_URL`, `PANDA_PUBLIC_SUPABASE_KEY`: the project URL and its publishable key (`sb_publishable_…`). These are published in the page.
- `PANDA_PASSWORD_RESET_URL`: optional, the website's "Forgot password" page (section 4c). Published in the page; empty hides the link.
- `PANDA_VAPID_PUBLIC_KEY`: optional, the public half of this environment's notification keys (section 4d). Published in the page; empty hides the notification settings.
- `PANDA_SERVER_SECRET_KEY`, `PANDA_BOOTSTRAP_USERNAME`, `PANDA_BOOTSTRAP_PASSWORD`: only while creating the first coach. Delete the key and the password afterwards. The old name `PANDA_SERVER_SERVICE_ROLE_KEY` is still accepted.

Edge Function secrets are set on each project with `npx supabase secrets set NAME=value --project-ref <ref>`; no script reads them from these files. `.env.production.example` lists them so none is forgotten.

**Website signing key ids.** Development keeps its current key id, `k1`. Production uses key id `prod1` (`PANDA_SIGNUP_HMAC_KEYS="prod1:<base64>"`, and `PANDA_SIGNUP_KEY_ID=prod1` on the live website). No code change is involved: any id of 1–32 letters, digits, `_` or `-` works. Separate ids make a mix-up obvious: a request signed for development that reaches production is refused as `unknown_key`, not as a bad signature.

## 1. Requirements and location

Install Node.js >=22.13 and npm. Use a supported current Node release. Install Git only if you want to explore the history bundle. Open a terminal INSIDE the extracted Train-With-Panda directory. Do not publish the whole package.

Run:

```sh
npm ci
```

This also installs the pinned Supabase CLI and Wrangler. Sign the CLIs in to your own accounts once:

```sh
npx supabase login
npx wrangler login
```

## 2. Create and install your database

In your Supabase account create a new project, choose a region and retain its database password privately. From the project settings obtain the project reference, the HTTPS project URL, the publishable key (`sb_publishable_…`) and the secret key (`sb_secret_…`). New projects have only these keys; projects with the legacy `anon` / `service_role` keys work too. Only the URL and the publishable key belong in the browser. The secret key is used locally once, to create the coach.

Copy the template for the environment (`.env.example` to `.env.local`, or `.env.production.example` to `.env.production`) and fill in the guard and public values (section 0). Then:

```sh
npm run db:push:dev      # or: npm run db:push:prod
```

This creates all tables, RLS rules, database functions and shipped library content using the 57 migrations in supabase/migrations/. No separate data seed is needed. See database/MIGRATION-ORDER.txt.

Alternative without db push: on a NEW empty Supabase project run database/FRESH-INSTALL.sql in the SQL Editor. It concatenates the same 57 migrations; do NOT use both methods. The combined file does not register CLI migration history. If later switching to CLI updates, compare the schema and mark the actually applied migration versions using `npx supabase migration repair --status applied VERSION --linked` after linking that project (each version is the digits before the underscore in its filename). Do not blindly replay or reset a populated database. CLI migrations are the recommended method.

Enable the email/password Auth provider. Disable public user signup and anonymous sign-in. Set the minimum password length to 12, as the portal requires. Accounts use a username mapped internally to username@accounts.panda.invalid; keep that namespace unchanged across frontend, bootstrap script and Edge Function. It is not an email-delivery address. Accounts are created with confirmed email by the server and do not use invitation, recovery or magic-link emails, so custom SMTP and email templates are not needed. Leave optional password-change email notifications disabled. Password resets are performed by the coach in the app, or by email through the website (section 4c); Supabase itself sends no reset email. Set the Site URL to the portal's address. These Auth settings are not in the migrations or in supabase/config.toml: set them in each project's dashboard.

## 3. Reserve your Cloudflare Pages project

Create one Pages project per environment, with different names, and put each name in that environment's `PANDA_PAGES_PROJECT` (and the account that holds it in `PANDA_CLOUDFLARE_ACCOUNT_ID`; for production, create it in the coach's account with `CLOUDFLARE_ACCOUNT_ID` set to that id):

```sh
npx wrangler whoami
npx wrangler pages project create YOUR_PAGES_PROJECT --production-branch main
```

This handover uses static Cloudflare Pages, with no Worker API, KV, D1 or R2 binding. Its backend is Supabase. The portal's address will normally be https://YOUR_PAGES_PROJECT.pages.dev; use the actual address reported for YOUR project as `PANDA_PORTAL_URL`.

## 4. Edge Function secrets

Allow your exact app origin (scheme and hostname, no trailing slash):

```sh
npx supabase secrets set PANDA_ALLOWED_ORIGINS=https://YOUR_PAGES_PROJECT.pages.dev --project-ref YOUR_PROJECT_REF
```

The functions themselves are deployed by `npm run deploy:<env>` (section 6). supabase/config.toml sets verify_jwt=false at the gateway. The function itself validates each request token against Supabase Auth and checks the authoritative account/role table. Keep these checks intact. The functions get the project's keys from Supabase: the `default` entries of `SUPABASE_SECRET_KEYS` and `SUPABASE_PUBLISHABLE_KEYS` first, the legacy `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY` if those are missing. Without a URL or keys both functions answer 503 `not_configured`. Calls made with an API key alone send it only in the `apikey` header. Do not copy server keys into Cloudflare static assets.

If using multiple origins, pass the complete comma-separated PANDA_ALLOWED_ORIGINS value in quotes. Do not allow '*'. When adding a custom domain, update the allowed origins and Supabase Auth URL configuration (Site URL and any needed redirect URLs) to your own addresses. For a separate preview deployment allow that exact preview origin too.

## 4b. Optional: website signup function (panda-signup)

Only needed if your website creates client accounts after payment (SIGNUP-DESIGN.md). The website's server calls `panda-signup` with an HMAC-signed request; the function creates an onboarding client and returns a one-time setup link (48 hours) that the website emails to the customer. The portal itself still sends no email.

Generate two separate random keys (for example `openssl rand -base64 32`, twice). The signing key is shared with the website; the token key never leaves Supabase. Use a new pair for each environment. The key id is `k1` on development and `prod1` on production (section 0).

```sh
npx supabase secrets set PANDA_SIGNUP_HMAC_KEYS="prod1:SIGNING_KEY_BASE64" --project-ref YOUR_PROJECT_REF
npx supabase secrets set PANDA_SETUP_TOKEN_KEY="TOKEN_KEY_BASE64" --project-ref YOUR_PROJECT_REF
npx supabase secrets set PANDA_PORTAL_URL=https://YOUR_PAGES_PROJECT.pages.dev --project-ref YOUR_PROJECT_REF
```

PANDA_ALLOWED_ORIGINS (section 4) must include the portal address, because the setup page calls this function from the browser. Do NOT add the website's address: its call is server-to-server. Optional: PANDA_SIGNUP_MAX_PER_HOUR (default 60) caps new accounts per hour. Never name these secrets PANDA_PUBLIC_*.

Website side (Laravel): keep the key id and signing key in the website's `.env` (outside the web root, not in git), read them only in `config/services.php`, and never log request headers or response bodies (the response contains the setup link). Each request:

- `POST https://YOUR_PROJECT.supabase.co/functions/v1/panda-signup` with a JSON body, for example `{"action":"create_client","order_ref":"WEB-1001","email":"…","name":"…","slug":"elite-3-months","paid_at":"2026-11-16T10:00:00Z","amount":499,"currency":"AED"}` (amount, currency and paid_at are optional) or `{"action":"resend_setup","order_ref":"WEB-1001"}`.
- Headers `X-Panda-Key-Id: <key id>` (`k1` on development, `prod1` on production), `X-Panda-Timestamp: <unix seconds>`, `X-Panda-Nonce: <new UUID per attempt>` and `X-Panda-Signature: v1=<hex HMAC-SHA256(key, canonical)>`, where canonical is `"v1
" + timestamp + "
" + nonce + "
POST
/panda-signup
" + hex(SHA-256(exact body bytes))`. In PHP: `hash_hmac('sha256', $canonical, base64_decode($key))`.
- Branch on the response's `code` and `retryable`, never on `message`. `created` (201) and `already_created` (200) are success; send the email with `setup_url`. Retry `retryable: true` responses (409/429/5xx, honour `Retry-After`) with a new nonce; a timeout is also safe to retry. `email_exists`, `unknown_package` and `order_conflict` need a person. With renewals and refunds switched on there are more answers, and the action `refund_order`: section 4m.

Rotate the signing key by adding a new id in front, for example on production `PANDA_SIGNUP_HMAC_KEYS="prod2:NEW,prod1:OLD"`, switching the website to prod2, then removing prod1. The package mapping lives in the `panda_signup_products` table (slug, package, check-in day, access days; the plan columns are unused since migration 056); edit it in the Supabase table editor or SQL. An unknown or inactive slug is refused, never given a default package. The website slugs are `starter-`, `pro-` and `elite-` followed by `1-month`, `3-months`, `6-months` or `12-months` (migration 028); the older `level-*` slugs are inactive from migration 031 and are refused. The coach sees the mapping, read-only, on the Packages page.

## 4c. Forgot password and the coach's daily email

Both are sent by the website and both are off until switched on there (Admin > Settings > Coaching portal emails). They use the signed requests of section 4b, so no new secret is needed. Optional: `PANDA_RESET_MAX_PER_HOUR` (default 20) caps reset emails per hour.

- **Forgot password** (migration 037, actions `request_reset`, `check_reset`, `complete_reset`). A client enters their email on the website. The portal finds the client by their recovery email and returns a link to `/#reset=…`: one use, 60 minutes. The website's answer is the same for every address. A reset sets the password and ends every session; it never changes the package, access dates or intake.

| Client | What they get |
|---|---|
| Active | A reset link |
| Expired | A reset link; access stays expired |
| Paused or archived | An email asking them to contact the coach, no link |
| Never finished website setup | Their setup link (setting that password starts access, as usual) |
| No recovery email, or an unknown address | No email |

- **Recovery email.** Website clients get their order email when they finish setup. For clients you added by hand, open the client's access window (Clients > the client > Access), check the address with the client and save it under "Recovery email". Without one, use "Issue new start password" as before.
- **Daily summary** (migration 038, action `coach_summary`). At most one email a day, at the time and time zone in the website's settings, only while messages, submitted check-ins or new intakes are waiting. Numbers and the portal address only.

Order for each environment: `db:push`, then `deploy` (functions and page) with `PANDA_PASSWORD_RESET_URL` still empty; then the website release with both switches off; switch them on and test; last, set `PANDA_PASSWORD_RESET_URL` and deploy again so the sign-in page shows "Forgot password?".

## 4d. Notifications and "Stay signed in"

Both are migration 039 (the health report was added by 040 and exists only while the health log is on). "Stay signed in on this device" is a checkbox on the sign-in form and in Settings, off by default. The session is then kept in the browser instead of the tab, for 30 days after the last use. "Sign out" ends the sign-in and the notifications on that device only. "Sign out of all devices" in Settings (for a lost phone or a shared device), a password change or reset, pausing, archiving or deleting the account ends both on every device: another device notices when it is next opened or brought back into view, or within 5 minutes while it is open. After the person changes their own password, the device they did it on stays signed in.

Notifications are switched on per device in Settings > Notifications, which has a switch for each kind:

| Event | Goes to | A tap opens |
|---|---|---|
| New message | Coach or client | That conversation |
| Check-in submitted | Coach | Check-in reviews |
| Intake submitted | Coach | Clients |
| Access ends in 7 days, then in 1 day | Coach, one for all clients, from 08:00 in the default time zone | Overview |
| Health report that is new, worse or back (section 4e) | Coach, one until the coach has looked or an hour has passed | Overview |
| A client who has not logged for 3 days (section 4h) | Coach, one a day for all clients, from 09:00 in the default time zone | Overview |
| Check-in reviewed | Client | Check-ins |
| Plan published, updated or assigned | Client, 10 minutes after the last change | That plan |
| A reminder the client chose (section 4g) | Client, at the chosen time, only while it is still open | Today card, or check-ins |
| A meal reminder the client chose (section 4g) | Client with Pro or Elite, at the chosen time, only while that meal is not logged | Eat, at that meal |
| Hello after 2 days without a log (section 4h) | Client with a reminder on, at 10:00 | Today card |

The wording is fixed and generic (`supabase/functions/panda-push/handler.js`). A conversation gives one notification until it is read, or until an hour has passed. The browser's own push service (Google, Microsoft, Mozilla or Apple) delivers the notifications; their content is encrypted for the device.

Setting it up, for each environment, in this order:

1. `npm run db:push:<env>` (migration 039).
2. `npm run push:keys:<env>` makes this environment's own keys and stores them as the function secrets `PANDA_VAPID_PUBLIC_KEY` and `PANDA_VAPID_PRIVATE_KEY`. The private key is never shown. It prints the public key: put it in the environment's settings file. Never reuse the dev keys for production. Replacing keys later means every device must switch notifications on again.
3. `npm run deploy:<env>` publishes the function, the service worker (`/sw.js`), the manifest and the icons. From here Settings shows Notifications.
4. `npm run push:schedule:<env>` creates the caller's key in Vault and two pg_cron jobs: `panda-push-send` looks at the queue every 15 seconds and calls the function only when something is due; `panda-push-hourly` checks access dates, ends sessions not used for 30 days and tidies up. Nothing is sent before this step.

To stop all notifications: run `select cron.unschedule('panda-push-send');` in the SQL Editor. To hide the setting too, empty `PANDA_VAPID_PUBLIC_KEY` in the settings file and deploy. Leave `panda-push-hourly` running: it is also what ends unused sessions.

Nothing arriving? Look at the logs of `panda-push` (counts and HTTP statuses only). 403 from a push service means the public key in the page and the function's keys do not match. On iPhone and iPad the portal must be on the Home Screen (iOS 16.4 or later).

The service worker only shows notifications and opens pages. It has no fetch handler and no cache, so a deploy shows at the next page load; `npm run check` stops a build whose `sw.js` fetches or caches anything.

## 4e. Health log

Migrations 040 and 041. Clients in every package report injuries, illness, pain and limitations on the **Health log** page; the weekly check-in links to it. It is separate from the intake questionnaire, which stays locked as the original record. It needs no key or schedule of its own.

**Switch: ON on dev, OFF on production.** The switch is in each environment's own database and is off in a new one.

- `npm run health:on:<env>` and `npm run health:off:<env>` set it. No deploy is needed. The production commands have the usual checks and ask for the project ref.
- While it is off, clients and the coach see nothing of it: no menu entry or page, no check-in question, no attention items or warnings, and no "Client updates" switch. The portal does not ask for it, and the database refuses every new entry and change.
- Open pages follow at their next refresh, when the tab is opened or brought back into view. A report sent from a page that has not refreshed yet is refused.
- Switching it off keeps the entries. They come back when it is switched on, and "Delete client and all data" removes them either way.
- Switching it on adds "Client updates" to every coach device that has notifications on, also where the coach had turned that one off.
- `health:on:prod` stops while the current consent wording is a draft. Dev is allowed to use the draft.
- In an emergency it can also be switched off in the SQL Editor: `select panda_private.health_log_switch(false);`

- **Data.** `panda_health_issues` (each problem as it is now), `panda_health_history` (a copy of every version) and `panda_health_notes` (the coach's private note, what is waiting, when it was seen). Nobody writes to them directly; the `panda_health_*` functions check the person, the values and the version. A client reads only their own problems and history. Nothing a client can read changes when the coach marks a report as seen.
- **What the coach sees.** New reports, problems that got worse and problems that came back stay on the attention list until marked as seen. The database decides what is worse: training is affected more than before, or one side has become both. The training, cardio and nutrition editors, the client's settings, the client list, the calculator, "Add to client plan" and assigning a supplement plan show the current problems of every client concerned. They never stop a save.
- **Consent before the coach adds.** The coach can add an entry only for a client whose consent is recorded: in the health log, or in a submitted intake (migration 032). Otherwise the coach sees the reason instead of the button. An intake submitted before 032 has no recorded consent and does not count.
- **When it cannot load** every one of these places says so. It never shows "no problems" instead.
- **Notification.** "A client update needs your attention." It never mentions health. After one is sent, no other follows until the coach has marked the reports as seen or an hour has passed. The switch in Settings is "Client updates", added to the coach's devices when the health log is switched on.
- **Not in the data export.** "Export data" and "Restore data export" do not contain the health log. Supabase's database backups do.
- **Deletion.** "Delete client and all data" removes the problems, history, private notes and consent. There is no automatic deletion after a client is archived.

**Live test on dev (`npm run test:live:health:dev`).** Never on production. Same needs as the live media test (section 7), and Google Chrome. It creates a temporary coach and two clients, checks what each can read and write, uses the pages on a phone-sized screen, deletes one client through the portal and removes everything again. A coach device on dev with notifications on may get one alert while it runs.

**Consent.** Approved by the business owner, 29 December 2026. Legal review still open. Before the first report the client agrees once to this statement (version 2, migration 042; the same words as version 1). The exact wording shown, its version, its language and the time are saved in `panda_accounts.health_consent`.

> I agree that Train With Panda stores the health information I add to this health log, and that my coach uses it to plan and adjust my coaching.
>
> أوافق على أن تحتفظ Train With Panda بالمعلومات الصحية التي أضيفها إلى هذا السجل الصحي، وأن يستخدمها مدربي لتخطيط تدريبي وتعديله.

The form shows no DRAFT mark now; it would show one only if the newest version were marked as a draft. The wordings are rows in `panda_private.health_consents`, one per version with both languages. They cannot be changed or removed. The portal always shows the newest.

**Changing the wording,** for example after the legal review. Create a new migration with both texts as the next version, add it to `database/MIGRATION-ORDER.txt` and `database/FRESH-INSTALL.sql`, and raise the migration counts here, in `database/README.md` and in `tests/verify.cjs`:

```sql
insert into panda_private.health_consents(version,en,ar,draft)
values(3,'New English text','New Arabic text',false)
on conflict (version) do nothing;
```

No portal code changes. Clients who already agreed keep the exact wording they accepted and are not asked again.

**Switching it on in production, later.** The business owner decides when. Migrations 040–042 and the app must already be in production; no deploy is needed.

1. `npm run health:on:prod`. It should answer `"health_log": "on"` and `"consent_is_draft": false`. The wording is no longer a draft, so only the usual checks (`main`, clean and pushed) and the prompt for the project ref hold this command back.
2. Reload the portal as the coach: the health button is on the Clients page, and "Client updates" is in the notification settings.

To undo: `npm run health:off:prod`.

Questions for the legal review, which is still open: whether the client can withdraw the consent, how long the log is kept after a client leaves, whether clients who agreed to an earlier version must agree again (today they are not asked), and whether the consent in the intake covers entries the coach adds.

## 4f. Today screen

Migration 043. The client logs the day on Today (Home): supplements, meals, steps, water and the workout, with a daily score. It needs no key, schedule or switch. Since the five tabs (section 4i) the same day can also be logged on Eat (meals) and under a workout.

- **What counts.** Only what the package includes and a plan or target asks for that day. Workout: a session on that weekday in the training plan. Steps: the client's steps target. Water and meals: the nutrition plan. Supplements: the client's supplement plan. Starter has steps and workout; Pro and Elite have all five.
- **Score.** Each area counts from 0 to 1 and all areas weigh the same; the score is their average, rounded down. Supplements: taken of planned. Meals: followed or swapped of planned. Steps and water: the part of the target, at most 1. Workout: done or not. The database works it out (`panda_private.day_score`) and keeps it in `panda_days.score`.
- **Supplement times.** The coach chooses the time in the supplement plan ("When on the Today card"). Without a choice it is read from the timing text. "Only when needed" is not asked for and does not count. Pre- and post-workout ones are asked for on training days only.
- **Meals.** The training-day or rest-day menu is chosen by its name; the client can pick another. A meal without an answer shows "Not logged".
- **Busy Day.** At most 2 from Monday to Sunday. Normally half the steps, water and meals, and the workout is optional. The coach can change this per client in the client's settings.
- **Streak.** Days in a row with 80% or more. Days on which nothing is planned are skipped, and today never breaks it.
- **Corrections.** Today and yesterday, in the client's own time zone. Progress > Daily records can still change older steps and water, but not the score of a day that is over.
- **One number.** Steps and water are the day's activity record, the same one Daily records and Eat use. "Sleep, cardio, habits and notes" on Today go into it as well.
- **Weak connection.** A tap waits in the client's browser (ids and numbers only) until the database has answered, and counts once however often it is sent.
- **Not in the data export.** "Export data" contains steps and water, not `panda_days`. Supabase's database backups contain everything.

**Live test on dev (`npm run test:live:today:dev`).** Never on production. Same needs as the health log's live test. It creates a temporary coach and a Starter, a Pro and an Elite client, logs a day with each on a phone-sized screen, and removes everything again. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots; `PANDA_LIVE_OLD=<address of an earlier dev deployment>` also compares how fast Home is.

## 4g. Reminders

Migrations 044 and 055. A client can ask for a friendly notification when something of the day is still open. It uses the notifications of section 4d and the Today screen of section 4f, and needs no key, schedule or switch of its own. For clients nothing changes until they choose a reminder.

- **Settings > Notifications.** Off by default. Kinds: supplements, steps, finish today's log, and the weekly check-in. Only what the package and plans include is shown, so the check-in is Elite only. The client picks a time for each, from 07:00 to 21:30 in half hours. The choices belong to the account and count for every device with notifications on.
- **The offer.** After the first logged day the Today card asks once, with "Choose reminders" and "No thanks". It stays until one of the two is tapped, and then never comes back.
- **Pause.** For 1 day, 1 week or until a date. Reminders start again by themselves.
- **Pause for Ramadan.** Its own heading and button in the same place, as soon as one reminder is on. One tap takes the expected dates of the next Ramadan (Umm al-Qura calendar), also months before. The client can change both dates, because it may start a day earlier or later where they live. All reminders rest, not only meals, and start again by themselves. It is kept apart from the other pause, so "Pause for 1 day" does not undo it. A row on Eat, "Meal reminders", leads there.
- **Just before sending** the database checks everything again (`panda_private.reminder_left`): the task is still open, the client is active, set up, started and not expired, reminders are not paused, and the day is not a completed Busy Day.
- **What counts as done.** Steps: the target. Supplements: the morning ones, from 12:00 also those around the workout, from 17:00 also the evening ones. The log: everything has an answer; a meal marked "Missed" is an answer. Check-in: one was sent this week (Monday to Sunday). It is only asked for on the client's check-in day.
- **At most 2 a day** (meals are counted apart), on the client's own calendar. On the check-in day one of the 2 is kept for the check-in while it is open. Messages, reviews and plan notifications do not count and are never held back.
- **Quiet from 22:00 to 07:00** in the client's time zone, the one on their profile, or else the portal's default.
- **Never late, never twice.** Sending starts within 30 minutes of the chosen time or not at all, and a phone that is off gets it within an hour of that time or not at all. A reminder that may have arrived is not tried again, so in a rare fault one is lost rather than sent twice.
- **Text.** Fixed lines in `supabase/functions/panda-push/handler.js`. They name no supplement, number, food or health detail.

**Meal reminders (migration 055).** Off by default. Every rule above applies to them too: quiet hours, pauses, a completed Busy Day, the client's time zone, never late and never twice.

- **Who.** Packages with nutrition (Pro and Elite), while a published nutrition plan is assigned. Starter does not see them.
- **Which and when.** Settings has one line for each meal time of the plan. Meals of several day menus at the same time are one line, with all their names. The plan's own time is suggested; the client can take any half hour from 07:00 to 21:30. A time the plan has outside these hours is moved to 07:00 or 21:30. A meal whose timing is only text ("As planned") gets a time spread over the day.
- **Only if that meal is not logged.** Followed, Swapped and Missed are all answers. Only the menu that counts today is looked at. On a Busy Day the reminders end when its smaller number of meals is reached.
- **At most 3 a day.** They take nothing from the 2 other reminders, and those take nothing from them.
- **Two within 30 minutes: one is sent.** This is for two meals, and for a meal and another reminder. The earlier one is sent and the other one does not follow later; at the same time the meal is sent. The weekly check-in always goes first. Two reminders that are not for meals still both arrive.
- **When the coach changes the plan.** A meal moved by up to 90 minutes keeps the client's choice, at the client's time. A choice that fits no meal of the new plan rests: nothing is sent, and Settings shows that meal as off.
- **Text.** "Time for your next meal. Your plan is ready." Always the same: no food, no calories, and never that something was missed.
- **A tap** opens Eat at today's menu, with that meal marked, in view and its three answers under it. The tap logs nothing. The address holds only the meal's place in the menu (`#/nutrition?meal=2`).

To stop all reminders and keep the other notifications, run this in the SQL Editor: `create or replace function panda_private.reminder_queue(p_at timestamptz default now()) returns integer language sql set search_path='' as 'select 0';`. Re-run migration 055 to bring them back; the clients' choices are kept.

**Live test on dev (`npm run test:live:reminders:dev`).** Never on production. Same needs as the other live tests, and notifications must be scheduled on dev (`npm run push:schedule:dev`). It creates a temporary coach and four clients, registers real push addresses at Mozilla's public push service, reads what arrives there, and removes everything again. The fourth client tests the meal reminders. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 4h. Coach overview and client pages

Migration 045. The database groups clients by how their last 7 finished days went, and every client has one page. Section 4j says where the coach sees it. It uses the daily scores of section 4f and the notifications of section 4d, and needs no key, schedule or switch of its own.

- **Colours,** decided by the database (`panda_private.client_light`), never by the page:

  | Group | When |
  |---|---|
  | Red, "Not logging" | 3 finished days or more in a row without a log |
  | Red, "Logging, but behind" | An average under 50% |
  | Yellow, "Slipping" | 50 to 79% |
  | Green, "On track" | 80% or more |
  | Grey, "New" | The first 7 days, not signed in yet, still being set up, or not started yet |
  | Grey, "Nothing planned" | The plans ask for nothing to log |

- **What counts.** Today is not finished, so it does not count; logging today does end a quiet spell at once. A day without a log counts as 0. A day on which the plans ask for nothing is left out. No day counts before the client's start date, before the account was made, or before the first day anyone used the Today card.
- **Left out:** paused, archived and expired clients. They are in the client list under Paused and Archived.
- **At risk, day 2.** After 2 finished days without a log the client gets one friendly notification at 10:00 their time, only if one of their reminders is on and not paused. It follows every rule of section 4g and counts in the 2 a day. One per quiet spell.
- **At risk, day 3.** After 3 days the client is on the coach's attention list until they log, also in their first 7 days. The coach gets one notification a day at most, from 09:00 in the default time zone, only when someone new is on the list, and without a name.
- **Buttons.** "Message" opens the conversation in the portal. "WhatsApp" is a normal link to wa.me and needs the client's number with its country code: on the client's page under More, Edit. Nothing is written or sent by itself.
- **Client page.** Six parts: Plans (with targets and the plan history), Check-ins and progress (with scores and photos), Health and intake (with the profile), Package and access, Private notes, and More (contact, login, messages, invoices). A part is asked for and drawn only when it is opened. Reading the messages there does not mark them as read.
- **Plan history** is kept from this migration on. What a client had at that moment has no start date.
- **My profile,** for the client: package and what it includes, access end date, days left, and the intake with its date.
- **Faster start for the coach.** The coach's browser no longer loads everyone's daily activity. It loads one client's when their portal is previewed, and everyone's for a backup or a restore.

**Live test on dev (`npm run test:live:overview:dev`).** Never on production. Same needs as the reminders' live test. It creates a temporary coach and clients with made-up days, checks the colours, the page of one client and what a client can read, and removes everything again. For about a minute the dev coach account may see the temporary clients. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 4i. The client's five tabs

The page only: no migration, key, schedule or switch. Clients have at most five tabs at the bottom of the phone. Which ones depends on what their package contains, so a changed package changes the tabs by itself. The rest is behind the profile picture.

| Tab | Opens | Rows on it |
|---|---|---|
| Today | One green button that follows the day, and one line for each thing to log | |
| Train | Today's or the next workout, and all sessions | Cardio, Exercise guides |
| Eat (only with nutrition or supplements) | Today's meals, logged here or on Today; the grocery list is a small button | Recipes, Supplements |
| Progress | "Add weight", photos, body measurements | Daily records (the old Activity page) |
| Coach | The conversation | Weekly check-in (only in Elite, marked when due), Report a problem, Guides |
| Profile picture | | My profile, Coaching roadmap or "Complete your setup", Contact details, Settings, language, sign out |

- **Addresses.** Every old address and every notification opens the same page as before. Links that were already sent keep working.
- **"The menu is simpler now".** Clients who used the old menu see once where things went. New clients do not. It is remembered per browser.
- **The first week.** In the first 14 days, or while the client is still being set up, Today asks for one thing at a time: the intake, a look at the plan with three separate confirmations, the first day, the first weight, the first photo. The last two have "Not now". A due check-in comes before the last three.
- **No plan yet.** When a client's plan is taken back or not published, Today, Train and Eat say "Your coach is preparing your plan." with "Message your coach".
- **Weight.** "Add weight" is one number for today. It goes into today's measurements and leaves the others as they are.
- **Report a problem** opens the form at once. When a problem is already on the list, the list opens, because it may only need an update.
- **Sizes.** On a phone, text from 14 px (the labels under the five icons are 13 px) and buttons from 48 px. `tests/phone.cjs` checks this on every client page except the intake, in English and Arabic.

**Live test on dev (`npm run test:live:simple:dev`).** Never on production. Same needs as the Today screen's live test. It creates temporary clients, does the everyday tasks by touching the screen, counts the taps, checks what the database saved, and removes everything again. The dev coach gets three test messages while it runs. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots; `PANDA_LIVE_OLD=<address of an earlier dev deployment>` also compares how fast Home is.

## 4j. The coach's five tabs

Migration 046 and the Edge Function `panda-accounts` (deployed by the same command as the page). No key, schedule or switch. The same five entries are at the bottom of the phone and in the menu on a laptop.

| Entry | Opens | Rows on it |
|---|---|---|
| Overview | "Needs you today": only clients who need the coach, worst first, each with one short reason and one button | On track, New, Check-in reviews |
| Clients | One line for each client: colour, reason, package, end date, Open. Search and filters | |
| Messages | The conversations | |
| Plans | Training, cardio, nutrition and supplement plans, each with its number of unfinished drafts, and "Create plan" | The calorie calculator |
| Library | Exercises, cardio exercises, recipes, foods, guides and content | |
| Profile picture | | Packages, Invoices, Contact details, Settings, language, sign out |

- **Addresses.** Every old address and every notification opens the same page as before.
- **Reasons,** worst first: a health report, a health answer to check (while the client is being set up, or for 7 days after the intake), no log for 3 days, behind, access ended, a check-in to review, an intake that is in or differs from the profile, slipping, access that ends within 7 days.
- **The bell** no longer lists unfinished plan drafts. They are a number in Plans.
- **Nothing in a list saves at once.** Plans, package and dates change in a window with a Save button.
- **Add client** asks for name, username, package, end date, and email and phone (optional). The end date is filled in from the package: its weeks, today included, as for a client from the website. The email is also saved as the address for password links. The client starts with the standard training and nutrition plan, as from the website, until the coach changes them; without those, with a published plan that nobody follows. Everything else is on the client's page.
- **The intake** keeps the client's own answers about themselves (migration 046). When it is submitted, age, height, weight, goal, name and gender go only into profile fields that are empty. Where the coach entered something else, his page shows both values, with "Keep mine" and "Use the intake". Intakes submitted before 046 are not compared.
- **"Intake not finished"** is shown in the client list and on the client's page. When a plan is made or assigned while age, height, weight, goal or the intake is missing, the coach sees what is missing. He can still save.
- **Making a client active** still needs age, height, weight and goal weight. The intake does not ask for the goal weight.
- **Plan editor.** Days are folded. "Save plan" stays in view.
- **Sizes.** As for the client: text from 14 px and buttons from 48 px on a phone. `tests/layout.cjs` checks every coach page, the page of one client, the plan editors and the main windows, in English and Arabic.

**Live test on dev (`npm run test:live:coach:dev`).** Never on production. Same needs as the Today screen's live test. It creates a temporary coach and clients, does the coach's everyday tasks by touching the screen, counts the taps, adds a client who then sends an intake, checks what the database saved, and removes everything again. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 4k. The weekly check-in

Migration 048, for clients whose package includes check-ins (Elite). No key, schedule or switch.

**The client's form** (Coach > Weekly check-in) is one short page.

| Shown, not asked | Asked |
|---|---|
| Weight and how it changed since the week before, meals, supplements, average steps, workouts | How do you feel this week (5 choices, required), weight, photos (front, side, back) and a note (all optional) |

- **The numbers** cover the last 7 days up to the day of the check-in, and come from the daily log. They are worked out when the page opens and never copied into the check-in. Meals: followed or swapped, out of the meals that were answered. Supplements: taken, out of those planned on days with a tick. Steps: the average of the days with steps; today counts once the target is reached. Workouts: done, out of those planned. Weight: the newest of the 7 days next to the newest of the 7 days before.
- **"Not logged"** stands where nothing was logged, never 0%. An area without a plan is left out.
- **Weight and photos are kept once.** The weight goes into today's measurement and leaves the rest of it as it was. A photo is in Progress as soon as it is chosen, also when the check-in is sent later or not at all; "Remove" takes it out of both. Photos added in Progress in the last 7 days are on the form already.
- **Half-finished check-ins** are saved in the account while the client types, so they are also there on another device. Without a connection a copy stays on the device until it is saved; signing out removes it. Answers that were waiting in the old form are put into the note.
- **Earlier check-ins** of the old form keep every answer, for the client and the coach.
- The coach's preview of a client shows the form but cannot send it.

**The coach's page** (Overview, the bell, or Check-in reviews > Review) has everything on one page: this week next to last week, what the client wrote, the photos of this check-in next to the newest earlier photo of the same side, what changed in the health log since the check-in before, the last check-in with the reply, and the reply. On a computer the reply stays next to the rest. After "Send reply" the check-in that has waited longest opens; when none is left, the list. The private note is only for the coach. A reply can be changed later; the client gets no second notification for that.

**Voice replies are planned for later. Nothing is built for them.** Their place is marked "VOICE LATER" in `src/js/25-checkin.js`, between the text and "Send reply". They will need their own table and private storage bucket. Decide first who may listen and how long a recording is kept, and let "Delete client and all data" remove it.

**Live test on dev (`npm run test:live:checkin:dev`).** Never on production. Same needs as the Today screen's live test. It creates a temporary coach and two clients, checks the time zone at the first sign-in and when travelling, fills in half a check-in, finds it again in another browser, sends it, answers it as the coach, checks what the database saved, and removes everything again. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 4l. View as client

Migration 049. No key, schedule or switch.

On a client's page, "View as client" shows the coach that client's own pages.

- **Clearly marked:** a bar with "You are viewing the portal of ..." stays at the top of every page, with "Back to coach".
- **Read-only:** the buttons that add, change or remove something are hidden, and the portal refuses every save, upload and health-log change while the view is open. To change a measurement or a photo, the coach uses the client's page (Measurements, Photos).
- **Logged:** each view is written down before it opens (who, which client, when). If that fails, the view does not open. The coach sees the newest 20 on the client's page, under "Viewed as this client". The client does not see the log.

## 4m. Orders of returning clients, and refunds

Migration 050 and the Edge Function `panda-signup`. Two switches, both **off** after the migration. The website has the same two switches (Admin > Settings > Renewals and refunds). A renewal or a refund needs both sides on.

```sh
npm run renewals:on:dev     # or renewals:off:dev
npm run refunds:on:dev      # or refunds:off:dev
```

On production the owner runs `renewals:on:prod` and `refunds:on:prod`: portal first, then the website's switch. To stop, switch the website off first. Off means as before: the website emails the coach that this buyer already has an account, or that money went back, and the coach changes the access by hand. Nothing that was already added or taken back changes.

**A client who buys again** (renewals on)

| Who bought | What happens |
|---|---|
| Same package, access still running | The days go behind the last day |
| Same package, access over | The days count from today |
| Paused | The days are added, the client stays paused, the coach gets an email |
| Has not chosen a first password yet | The days follow the first order and start with the password |
| Deleted earlier | A new client, like anyone else. This works without a switch |
| Another package | Nothing changes until the coach decides, unless "credit" is on: section 4n |
| Archived, no end date, an email that several clients share, or an email that is only the contact email | Nothing changes until the coach decides |

A client is recognised by the email they bought with before or by their recovery email. Clients added by hand need a recovery email for this. The contact email is never enough by itself, because clients can change it.

**Money that went back** (refunds on)

| What | What happens |
|---|---|
| Full refund | The days of that order that are not used yet go. Days of other orders stay. Access ends at midnight at the earliest |
| Full refund before the first password | The access and the setup link end |
| Partial refund, lost dispute | Nothing changes until the coach decides. The portal suggests a number of days |
| Refund that comes before its order | It is remembered: the order then gives no access |
| Order the portal does not know | Nothing changes. The website emails the coach the steps by hand |

**Never twice.** The order number is unique in `panda_signups` and in `access_orders`, and stays there after the client is deleted. The same order or refund again gets the first answer and changes nothing.

**The coach's side**
- Overview shows "Orders and refunds waiting for you" above "Needs you today", only when there is one. "Decide" adds the days to a client, makes a new client, or closes the order.
- A client's page has "History of access" (Package and access): every change with its date, days, order and new last day, also the changes made by hand. The coach can add days, set the last day, undo the last change, and move an order to another client. Nothing is erased from the list. History and corrections work without a switch.
- Clients see none of it.

**What the website sends and gets.** `create_client` may have `"renewals":true`; without it the answers are the old ones. New answers: `renewed` (200: `days`, `access_expires_on`, `paused`, `setup_completed`), `order_waiting` (202: ask again later), `order_closed` (200) and `order_refunded` (409). `{"action":"refund_order","order_ref":"WEB-1001","kind":"refund","refunded":150,"total":499,"currency":"AED"}` tells about money that went back: `kind` is `refund` or `dispute`, `refunded` is everything refunded so far. Answers: `refund_applied`, `refund_waiting` (202), `refund_noted`, `refund_closed` and `refunds_off` (409). `panda-signup` refuses fields it does not know, so the portal is always released before the website.

## 4n. An order for another package

Migration 051. One switch in the portal, **off** after the migration. It needs renewals on. The website has no switch for it.

```sh
npm run credit:on:dev     # or credit:off:dev; the owner runs credit:on:prod
```

Off: an order for another package waits for the coach, as before. On:

| Order | What happens |
|---|---|
| A dearer package | It starts today. The money paid for the unused days becomes days of the new package |
| A cheaper package | It starts when the dearer days end. The coach can use "Switch now" on the client's page |
| Days that nobody paid for (free, test, added by hand), another currency, or an open refund | It waits. The coach types what was paid, 0 for free days, and sees the result before saving |
| Two packages where neither has everything of the other | It waits for the coach |

**How it is counted.** Credit = what was paid, less refunds, x unused days / days bought. Extra days = credit / the price of one day of the new order, rounded up once. Today counts as unused. Examples in AED:

| Has | Buys | Result |
|---|---|---|
| Starter 3 months (1,495), 60 of 90 days left | Elite 1 month (1,500) | Credit 996.67 = 20 days. Elite for 50 days |
| Starter 12 months (4,380), bought today | Elite 1 month (1,500) | Credit 4,380 = 88 days. Elite for 118 days |
| Elite 3 months (4,050), 40 of 90 days left | Starter 3 months (1,495) | Elite for 40 days, then Starter for 90. "Switch now": credit 1,800 = 109 days, Starter for 199 days |

- Dearer and cheaper come from the features on the Packages page: a package with everything of the other, and more, is the dearer one.
- A refund of the new order takes back only its own days. The days from the credit stay, in the new package.
- "Undo the last change" also puts the package back.
- The package that waits begins by itself: a pg_cron job (`panda-access`, every 15 minutes) made by `credit:on`. A new order of the same client does it too. The client sees "Next package" and its first day under their package.
- A client keeps their plans when the package changes. The new package decides what they can open. The coach sees each change on the client's page and checks the plans.

To stop: `credit:off`. Packages that already wait still begin on their day.

## 4o. Emails before access ends, and the Renew link

Migration 052 and `panda-signup`. The website sends the emails; the portal decides who is due. One switch on each side, both **off**. Both need renewals on.

```sh
npm run expiry:on:dev     # or expiry:off:dev; the owner runs expiry:on:prod
```

Then switch on "Email clients before their access ends" in the website (Admin > Settings > Renewals and refunds). To stop, switch the website off first.

- **When.** 14, 7 and 2 days before the last day, between 9:00 and 21:00 where the client is. The website asks every ten minutes.
- **Never twice.** The portal gives each email out once and looks again at that moment whether it is still due. If the website or the mail server fails while it sends, that one email is lost, not repeated.
- **Only the current one.** After days without the website, a client with 5 days left gets the 7-day email and not the 14-day one too.
- **Nobody gets one** who is paused, archived, has no end date, has not begun, has renewed, or has an order that waits for the coach. A last day that moves by less than 14 days does not start the emails again.
- **Address.** The recovery email. Until the client has chosen a password, the email of their order. **A client added by hand without a recovery email gets none.** The contact email is not used, because clients can change it.
- **Renew.** The button opens the checkout with the package and length of the client's last order, in the same currency. If the length is not known, it opens the page of that package. A client with a package that waits (section 4n) renews the one that ends last.
- **Another email at checkout.** The link carries the number of its email, so the days still go to the right client. The checkout says so and offers "Buy as a new client". Whoever has the link can only pay for that client.

**What the website sends and gets.** `{"action":"access_due"}` answers `due` with `notices` (number and kind, nothing about the client). `{"action":"claim_notice","notice":"…","claim":"…"}` answers `notice` with the address, name, package, `slug`, `exact`, `currency`, `expires_on` and `days_left`, or `notice_gone`. The same `claim` gets the same answer. `create_client` may have `renew_ref`, the number of the email.

## 4p. The 14-day rule: a buyer who never chooses a password

Migration 053 and `panda-signup`. Without it, access waits for the first password for ever. One switch on each side, both **off**. Both need renewals and refunds on.

**The rule is a DRAFT for a lawyer.** The website shows it in the terms, the receipt and the setup email only while its own switch is on. Don't switch it on before a lawyer has approved those texts.

```sh
npm run startrule:on:dev     # or startrule:off:dev; the owner runs startrule:on:prod
```

Then switch on "Start coaching 14 days after the payment" in the website (Admin > Settings > Renewals and refunds). To stop, switch the website off first.

- **Only new orders.** The website marks an order when it is placed while its switch is on. Orders from before, and orders without the mark, never begin by themselves.
- **Reminders** on days 3, 7 and 12 after the payment, between 9:00 and 21:00. Each has a new link that works for 7 days; the older links stop working. A link that is less than 12 hours old is not replaced.
- **Day 14:** access begins with all the days of the package, as with a first password. The client's page says "Started by itself 14 days after the payment". One last email goes out with a link. A password that is chosen later does not start the days again.
- **Never unannounced.** If no reminder could go out, access waits: one reminder first, then two days.
- **An account that was made late** (more than a day after the payment) gets 14 days from the day it was made.
- **Nothing begins and nobody is reminded** who has chosen a password, is paused or archived, has a last day from the coach, was refunded in full, or has a refund that waits for the coach.
- **The clock.** `access_tick()` runs every 15 minutes with `pg_cron` (the answer of the switch command says `"clock":true`), and each time the website asks who is due.
- **Switched off again:** nothing more begins by itself and no reminder goes out. Access that has begun stays.

**What the website sends and gets.** `create_client` may have `start_rule: true`. The answers `created`, `already_created` and `resent` then have `starts_on`. `claim_notice` for `setup_3`, `setup_7`, `setup_12` and `started` answers with `setup_url`, `setup_expires_at`, `username`, `order_ref`, `starts_on` and `expires_on`. The link is a credential: never store or log it.

## 4q. Plans: new clients start without one

Migration 056. No switch: it works as soon as the database and the page are released.

- **No automatic plan.** A new client has no training, cardio, nutrition or supplement plan, in every package, from the website or from "Add client". Clients from before keep what they have.
- **What the client sees.** "Your coach is preparing your plan." on Today, Train and Eat, with a button to message the coach. Library, steps, water, Health and messages work. Without a nutrition plan the water target is 3 liters.
- **Nothing is missed.** A day without a plan asks for no workout and no meals. The days of waiting do not count in the coach's overview, also not afterwards.
- **What the coach sees.** "Needs a plan · waiting 3 days" on Overview and on the client's page, until a training plan is assigned (in a package without training: a nutrition plan). The client then gets the notification "plan is ready".
- **The first plan makes the client active**, when the intake is in (section 4r). "Intake checked, make active" is there only for a client who needs no plan, or who got one before the intake was in.
- **Choosing a plan.** On the client's page, see section 4r.
- **A plan that several clients use.** The editor shows who uses it. "Make a copy for this client" gives one client a copy with your changes; the others keep the plan as it was saved.
- **Who still has a standard plan:** Plans > "Clients with a standard plan". These are the two plans that every new client used to get.
- **New and copied plans are clean.** "Create plan" starts empty. "Duplicate" keeps the days, exercises, meals and targets, and leaves out the client's name, the description, the notes and the calorie calculation. Texts that came with the portal stay.
- **Recipes in a meal plan** use the foods that are in Foods. They no longer add a copy for every ingredient. Older copies are listed under Foods > "Copies from recipes"; none is deleted.

**Live test on dev (`npm run test:live:plans:dev`).** Never on production. Same needs as the Today screen's live test. It creates a temporary coach and clients of all three packages without a plan, checks their pages and the coach's, assigns a plan, makes a copy of a shared plan for one client, checks what the database saved, and removes everything again, the copy too. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 4r. Plans from the client's page

Migration 057. No switch: it works as soon as the database and the page are released.

- **On the client's page, under Plans:** training, cardio, nutrition and supplements each have "Choose a plan", "Copy and change" and "Create new plan". Only what the package has is offered. The client's name and a short summary of the intake stay above the editor.
- **"Save and assign"** gives the plan to the client and goes back to the client. **"Save as draft"** does not assign: the client never sees a draft.
- **Whose plan it is.** A plan can belong to one client. The link is `client_id` in the plan, not the name in the title. In Plans it says "For: [name]" or "Template", with the filters All, Templates, Client plans and Drafts, and a search by plan or client.
- **A client's plan is for that client only.** The database refuses it for anybody else. "Make a clean copy" leaves out names, notes and numbers, and so does "Also save as a template".
- **Plans from before.** Nothing was marked. Where one client uses a plan, the portal offers "Mark as client plan".
- **The first plan makes the client active**, if the intake is in: training, or nutrition in a package without training. Age, height and weight come from the intake; only what is really missing is asked. Health answers are listed first, and the coach confirms to have read them.
- **No intake yet:** the plan is assigned and visible, and the client stays in onboarding. Today reminds them to finish the questions. When the intake is in, the coach presses "Intake checked, make active".
- **A health answer after the plan:** the Overview and the client's page say "Health answer: check the plan", until the coach has confirmed it, or for 7 days if the client is active already.
- **Goal weight is optional**, in the intake too. Empty shows "Not set". Intakes that were sent before stay as they are.
- **After an upgrade** that adds nutrition, the coach sees "Needs a nutrition plan".
- **Deleting a plan.** "Delete plan" shows who uses it and asks first. Supplements that a client has stay with the client. Plans that came with the portal cannot be deleted, only set to draft.
- **"Delete client and all data"** also deletes the plans made for that client, with their versions and notes. Templates, shared plans and personal plans that were never marked stay; the window names the last ones.
- **Nothing typed is lost.** Unsaved changes of a plan stay on that device (in the browser's storage) until they are saved or discarded, at most 30 days, and are removed at sign-out. If the plan was saved on another device meanwhile, nothing is overwritten: the coach keeps the changes as a separate draft or opens the newer plan.

**Live test on dev (`npm run test:live:client-plans:dev`).** Never on production. Same needs as the one in section 4q. It creates a temporary coach and four clients, goes through all of this on a phone-sized page, counts the taps, checks the database, and removes everything again. `PANDA_LIVE_SHOTS=<folder>` also saves screenshots.

## 5. Create the initial coach

Run this once per environment, after all migrations are applied (migration 029 is required for it on a new project). Put these in that environment's settings file:

- PANDA_SERVER_SECRET_KEY: the project's secret key (`sb_secret_…`, private). A legacy service_role key in PANDA_SERVER_SERVICE_ROLE_KEY also works.
- PANDA_BOOTSTRAP_USERNAME: your chosen coach username (3–32 characters, lowercase letters/numbers/dots/underscores/hyphens).
- PANDA_BOOTSTRAP_PASSWORD: your own random 12–128 character password.

Then run:

```sh
npm run bootstrap:coach:dev      # or: npm run bootstrap:coach:prod
```

The bootstrap refuses to create a second coach. If a coach already exists, skip it. After success remove the secret key and the bootstrap password from the settings file; the deploy scripts warn while they are still there. Change the initial password at first sign-in.

### The coach lost their password

There is no reset link for the coach account on purpose: it can open every client's data. Someone with this repository and the project's secret key resets it:

1. Be on `main`, clean and pushed (production only; the command checks).
2. In the Supabase dashboard of that project open Project Settings > API Keys and copy the secret key (`sb_secret_…`) into `PANDA_SERVER_SECRET_KEY` in `.env.production` (`.env.local` for dev).
3. Run `npm run coach:reset:prod` (or `coach:reset:dev`) and, for production, type the project ref.
4. Give the coach the username and temporary password shown. They are shown once. Tell them in person or by phone, not by email or chat.
5. The coach signs in and is asked to choose their own password. All their devices are signed out. Clients, plans and settings are not touched.
6. Remove `PANDA_SERVER_SECRET_KEY` from the file again and clear the terminal.

If the command says the password was not changed, the old one still works; run it again.

`npm run configure:<env>` writes deployment-config.json (gitignored) with that environment's public connection only; the deploy scripts do this themselves every time. The source remains unconnected; the build inserts the connection into public/index.html. `npm run build` on its own uses whichever environment was configured last, so never publish public/ by hand: use the deploy scripts, which check it.

`npm run build` first runs `npm run assemble`. That step regenerates standalone/Train-With-Panda-Portal.html from the source of truth, src/portal.template.html plus src/media/; the build then reads that file. The standalone is gitignored and overwritten on every build, so editing it directly has no effect. Make frontend changes in src/, then build and check.

## 6. Publish

```sh
npm run deploy:dev      # or: npm run deploy:prod
```

This builds and checks public/, deploys the Edge Functions to that environment's project and publishes public/ to its Pages project (section 0). It uploads the entire public directory, including all media, article pictures and _headers; uploading index.html alone breaks media. Build/check keep each public asset below Cloudflare's 25 MiB file limit. Never upload .env.local, .env.production, database files, scripts, the history bundle, src/ or the generated standalone HTML. This build is meant for CLI Pages upload; dashboard drag-and-drop has a smaller per-file limit and is not the recommended route for these media bundles.

**First release with separate photographs (branch perf/media-loading).** Photographs, films, code and styles are now about 2,500 separate files instead of six large bundles, so the first deploy to each Pages project sends about 80 MB. The script sends them ahead in parts of 6 MB as preview deployments of the branch `panda-upload`, then publishes as usual; on a 1 Mbps upload that takes about 20 minutes, and later deploys send only what changed. If it stops, run the same command again: it continues where it ended. The live portal does not change until the last step. There is no migration.

**Caching.** Everything under `/app/` and `/media/` is named after its content and kept by browsers for a year; index.html is checked on every visit, so a deploy shows at once. Do not add a `Cache-Control` line under `/*` in `_headers`: Cloudflare joins the values of all matching rules, and that line switched the one-year rule off before. The service worker still stores nothing. To undo a release, choose the previous deployment in Cloudflare > Workers & Pages > the project > Deployments > Rollback, or deploy the previous commit.

For future releases: back up the database/Auth privately, run `npm run db:push:dev`, test, `npm run deploy:dev`, test again, then the same with `:prod`. For frontend rollback use a previous Cloudflare deployment. Do not reverse database changes blindly; historical frontend snapshots are for inspection and are not guaranteed compatible with a newer schema.

## 7. Verify and operate

Use docs/ACCEPTANCE.md before handing access to users. If login works but coach account operations fail, check Edge Function deployment, allowed origin and function logs. Missing articles usually indicate unapplied database migrations; missing images indicate an incomplete public upload. If the app reports no connection, deploy again with the environment's deploy script.

In the update notes below, "apply it with `supabase db push`" means `npm run db:push:dev`, then (after testing) `npm run db:push:prod`; "build, check and deploy" and "deploy the function" mean `npm run deploy:dev`, then `npm run deploy:prod`.

**Updating an existing installation to client access expiry (migrations 021 and 022).** Order: `npm run db:push:<env>` (applies whichever of 021/022 is missing; both are additive), then `npm run deploy:<env>` (deploys panda-accounts and the app). Deploy the database first: an app built from this version still works against an older database, but not the other way round.

How expiry works: "Access expires on" is the client's last day of access. The client keeps full access until the end of that calendar day in the client's own timezone; access ends at 00:00 on the next day there (for example, 3 November for a client in Asia/Dubai ends at 00:00 on 4 November Dubai time, which is 20:00 UTC on 3 November). An empty date means no expiry. Paused and archived take precedence over the date. The coach chooses each client's country (and, for countries with several timezones, the city); this sets the client's timezone, which can also be overridden manually. Without a choice by the coach, the zone of the client's own device is saved at their first sign-in (migration 047, below); until then the default from Settings → Client access timezone counts (Asia/Colombo unless changed). The coach's browser is never read for it. The rule is enforced by the database on every request (RLS), with daylight saving handled by PostgreSQL time zones, so no scheduled job is needed and renewal works immediately. Clients see the coach's Email, Phone and WhatsApp from the Contact settings in the warning banner and when access ends, so fill those in.

**Updating an existing installation to the client intake questionnaire (migration 023).** Apply it with `supabase db push` before deploying any app version that uses the intake, then build, check and deploy as usual. The migration is additive and safe to re-run. It changes the installed panda_save and readable() functions in place and stops with "review migration 023" if the database does not already contain migrations 009, 010 and 014, or if the record kinds differ from those it expects; nothing is changed in that case. Migration 023 briefly locks panda_records while its updated checks scan the table, so run it at a quiet time. It also raises the revision of the coach settings record: a coach page that was open during the update asks for a refresh before its next settings save.

Intake data is health information. Clients see only their own intake; coach accounts see all intakes. The answers are never written to the activity log. Coach backups exported from the portal include intake answers once the app shows them, so store exported backups as securely as the database.

Intake retention: settings/brand.intake_retention_months sets how many whole months (1–120) a client's intake is kept after the client is archived. Migration 023 sets it to 24 (2 years) if it is not already set; an empty value means intakes are never deleted automatically. There is no automatic deletion yet: the value is stored for a future scheduled job, and until then intake records are removed only when the client's account is deleted.

**Updating to the client archive date (migration 024).** Apply it with `supabase db push` after migration 023; it stops with "review migration 024" and changes nothing if 023 is missing or if panda_save no longer has the client-edit guard it relies on. It adds no table lock and patches no function. From then on the database records when each client is archived (archived_at on the client profile) and removes the date when the client is un-archived; nobody can set it by hand. Clients already archived at upgrade time get the upgrade time as their archive date, so their retention period counts from the upgrade. Safe to re-run.

**Updating to website signup (migration 026).** Apply it with `supabase db push` after migration 025, then build, check and deploy the app, and only then deploy `panda-signup` (section 4b). It stops with "review migration 026" and changes nothing if 025 is missing (or was undone by a re-run of 023: re-run 025, then 026). It lets a client's age, height, weight and goal weight be empty until the client is active, requires age, height and weight before an intake can be submitted, adds the signup tables and the website package mapping, and adds `panda_extend_access(user_id, days)`. Website-created clients start as onboarding with no measurements and no access expiry; their access period starts when they first get a working password (migration 027; `panda_signups.access_start_due_at`, 14 days after payment, is recorded for a later job that is not built yet). The coach must set the four measurements before setting such a client to active.

**Updating to website access start (migration 027).** Apply it with `supabase db push` after migration 026; no app build or Edge Function deploy is needed. It stops with "review migration 027" and changes nothing if 026 is missing, if 026's patches were undone by a re-run of 023 (re-run 025, then 026, then 027), or if `panda_setup_finish` or `panda_extend_access` are not the 026 versions. From then on a website client's access period starts the first time the client gets a working password by any route: the emailed setup link, a coach's "new start password" from the client's Access button, or the client's own password change. It starts once, counts `access_days` from that day in the client's timezone, and is never extended or restarted by a later reset or password change; coach-created clients are unaffected. When it is applied, website clients who already chose a password without an access period get one starting that day (a date the coach had set by hand is kept); the database reports how many in a notice. Safe to re-run.

**Updating to the final website packages (migration 028).** Apply it with `supabase db push` after migration 026; no app build or Edge Function deploy is needed. It stops with "review migration 028" and changes nothing if 026 is missing. It adds twelve website slugs: `starter-`, `pro-` and `elite-` × `1-month`, `3-months`, `6-months` and `12-months`, on the essential, nutrition_only and coaching packages with 30, 90, 180 and 365 days of access. Each tier keeps the default plans and check-in day of the level-1, level-2 or level-3 row it replaces, including any change you made to them. It never overwrites existing rows and is safe to re-run. The six `level-*` slugs stay active, so orders the website has queued or is retrying still finish. Migration 031 deactivates them; on a project where 031 is not applied yet, you can instead run this once in the SQL Editor after the website's 48-hour retry window has passed:

```sql
update public.panda_signup_products set active=false,updated_at=now() where slug like 'level-%';
```

From then on an order with an old slug gets 422 `unknown_package` (it needs a person, see section 4b); clients already created from old-slug orders are unaffected.

**Updating to the account timezone guard fix (migration 029).** Apply it with `supabase db push`; no app build or Edge Function deploy is needed. Without it, `npm run bootstrap:coach:<env>` on a newly installed database (for example after `supabase db reset --linked`) fails with "permission denied for schema panda_private", because 022's timezone check on `panda_accounts` ran with the service role's rights. Projects whose coach was created before 022 never saw the error. 029 makes that check run with its owner's rights (SECURITY DEFINER, search_path pinned to empty), grants no privilege and changes no validation. It stops with "review migration 029" and changes nothing if 022 is missing or the check is not 022's version. Do not work around the error by granting the service role access to `panda_private`; the service role is meant to have none. If 022 is ever re-run, re-run 029 afterwards. Safe to re-run.

**Updating to the package defaults (migration 030).** Apply it with `supabase db push`. On a new project it names the three packages Starter (`essential`), Pro (`nutrition_only`) and Elite (`coaching`) and sets their features. It only changes a package that is still exactly as migration 002 seeded it (original name and features); a package someone has renamed or whose features were changed is left alone and named in a notice, so on a project where the packages were already set up by hand it changes nothing. Set those in the portal under Packages. Safe to re-run. Deploy the app version from the same release too: it lets clients without the roadmap feature complete the onboarding checklist, and shows links to fixed articles only when the client can open them.

**Updating to the website mapping (migration 031).** Apply it with `supabase db push` after migration 028, and deploy the app version from the same release. It stops with "review migration 031" and changes nothing if 028 is missing. It adds a read-only function the coach's Packages page uses to show, under each package, the website slugs that map to it (with inactive ones marked), and it deactivates the six `level-*` website products, keeping the rows. From then on an order with a `level-*` slug gets 422 `unknown_package`; clients already created from such orders are unaffected. A `level-*` row whose package or access days you changed by hand is left active and named in a notice. Without 031 the Packages page says the website mapping could not be loaded; everything else works. Safe to re-run.


**Updating to media storage (migration 033).** Apply it with `supabase db push` before deploying the app version from the same release. It creates two private Storage buckets, `progress-photos` (one folder per client, named by the client's user id) and `coach-media` (exercises/, recipes/, articles/), each limited to 1 MiB and image/jpeg or image/webp, with access rules: a client reaches only their own folder, the coach reads every client's folder and can upload into it and delete from it, coach media is readable by every signed-in account and written only by the coach, and signed-out visitors get nothing. Records then hold a file path instead of image data; base64 images are refused, and a path is accepted only once the file and its thumbnail are stored. A path that stops being used is queued in panda_private.media_trash, because SQL cannot delete stored files and deleting a user leaves their files behind. The migration stops and changes nothing if versioning is turned on for either bucket (deleted photos would be kept as old versions). It patches panda_save and validate_studio_entry in place: if migration 003, 007 or 013 is ever re-run, re-run 023, 025, 026, 032 and then 033. Safe to re-run.

**Updating to the photo uploader (migration 034).** Apply it together with 033, before deploying the app. Each progress photo record then stores who added it, "client" or "coach", set by the database from the signed-in account (never taken from the browser); the coach sees it on each photo. If 033 is re-run, re-run 034 after it. Safe to re-run.

The app version from the same release resizes every photo in the browser before upload (at most 1600 px, plus a 400 px thumbnail), re-encodes it as JPEG, which removes location and camera data, and refuses to upload if any such data is still found. A HEIC photo (the iPhone camera format) is converted the same way where the browser can open it (Safari); Chrome and Edge cannot, and the user is told to save it as a JPG. Safari on iPhone normally hands over a JPEG copy anyway, because the photo inputs do not list HEIC. Images are shown through signed links that last 5 minutes for progress photos and 1 hour for coach media and are signed again automatically when they expire. Supabase image transformations are not used. In the demo, photo uploads are off: there is no Add photograph button or image picker, only the note "Photos are available in your coaching portal."

**Updating to the intake consent record (migration 032).** Apply it with `supabase db push` before deploying the app version from the same release. It stops with "review migration 032" and changes nothing if migration 025 is missing or was undone by a re-run of 023. From then on, submitting an intake records the exact consent statement the client ticked (in English or Arabic) and the time. The new statement covers health information and progress photos; the line below it reads "To ask for your data to be removed, contact your coach." A client whose page was open during the upgrade is asked to reload before submitting, so nobody is recorded as agreeing to a statement they did not see. Intakes submitted earlier are not changed and show "Consent not recorded" to the coach; when the coach reopens one, the client must tick the new statement before resubmitting. **Before launch, have a native Arabic speaker check the Arabic statement** (in the migration and in `src/js/25-intake.js`, marked DRAFT); changing it later needs a new migration. Clients who submitted before 032 may already have uploaded progress photos without the photo consent; nothing blocks that, and only those clients are affected, because new clients consent before they can use the portal. If migration 023 or 025 is ever re-run, re-run 025, 026 and then 032. Safe to re-run; it adds no table lock.

**Updating to file clean-up and client deletion (migration 035).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it now also deploys the Edge Function `panda-media-sweep`), then `npm run media:schedule:<env>` once. That last step turns on pg_cron and pg_net, creates a random key in Vault (only its SHA-256 is kept elsewhere), and schedules two calls to the function: every 15 minutes for files that records stopped using, and daily at 03:17 UTC for files more than 24 hours old that no record uses (an upload whose save never finished). Running it again replaces the key and the schedule. Files are also deleted straight away by the portal after a photo is removed or an image replaced, once the database confirms no record uses them; the sweep is the safety net. Check the schedule in the Supabase dashboard (Integrations → Cron) and the function's logs (counts only). Safe to re-run.

Data removal requests: the coach opens the client's access settings (the shield button on the Clients page) and chooses **Delete client and all data**, typing the client's name to confirm. In one step this deletes the client's sign-in, account, profile, intake, check-ins, measurements, progress photo records, messages and history; the portal then deletes the client's photo files, and the sweep removes any it could not. It cannot be undone. The client's invoices are kept: they move to the coach with a copy of the client's name and email, stay printable, and can no longer be edited or removed in the portal. Website orders (panda_signups) are not linked to the account and are not changed. The coach's activity log records who deleted which account (username and user id) and when, with no name, email or health data. Take a backup first if one is needed, and keep your own note of the request and the date it was completed. Deleting the user in Supabase Auth (Authentication → Users) still works too, but deletes the invoices with the account; prefer the portal action.

**Photo backup to Cloudflare R2 (`npm run media:backup:prod`).** Supabase's database backups don't contain the photo files, so this command copies both buckets, `progress-photos` and `coach-media`, straight from Supabase to an R2 bucket in the coach's Cloudflare account. Nothing is written to the computer that runs it: each file passes through memory only. Run it after production is set up, then on a regular schedule (for example weekly):

1. In Cloudflare, create a private R2 bucket (no public access, no custom domain). If the data must stay in the EU, create it in the EU jurisdiction and set `PANDA_R2_JURISDICTION=eu`.
2. Create an R2 API token with **Object Read & Write** on that one bucket only. Put its access key id and secret, the account id and the bucket name in `.env.production` (see `.env.production.example`).
3. In Supabase (production) → Project Settings → API Keys, create a separate secret key named `backup` and put it in `PANDA_BACKUP_SECRET_KEY`. It can be revoked on its own without touching the Edge Functions.
4. Run `npm run media:backup:prod` from `main`, with a clean tree that matches GitHub (the same check as the other production commands; it asks nothing else, because it only reads production).

Each run copies files that are new or whose size changed, under `progress-photos/…` and `coach-media/…` in R2. A file deleted in Supabase (for example by "Delete client and all data") is moved in R2 to `removed/<date>/…` and kept there for 30 days (`PANDA_R2_KEEP_REMOVED_DAYS`), then deleted, so a mistaken deletion can be recovered for a month and a data removal request is complete in the backup after it. At the end it lists both sides again and stops with an error if they don't match. It prints counts only, never file names, keys or links. The keys stay in `.env.production`; the command passes only the backup settings to the backup script. To restore, copy the files back into the same bucket and path (for example with `rclone` or the R2 dashboard); the records already point to those paths. `media:backup:dev` does the same for dev if `.env.local` has its own R2 settings.

**Live media test on dev (`npm run test:live:dev`).** Runs only on dev, never on production. It needs the dev secret key in `.env.local` and a deployed dev portal (`npm run deploy:dev` first) and opens headless Edge or Chrome. It creates a temporary coach and two throwaway clients (usernames `live-<run>-coach`, `live-<run>-a`, `live-<run>-b`), adds a real phone-sized photo through the deployed portal, and checks storage, resizing and metadata removal, the bucket limits, that one client cannot reach the other's photos, the uploader label, signed link lifetimes, deletion, the scheduled sweep and "Delete client and all data". Whatever happens, it then deletes everything it created and checks that nothing is left; a run that was interrupted is cleaned up at the start of the next one. While it runs (about two minutes), the dev coach sees the throwaway clients on the Clients page.

**Updating to the performance advisor tidy-up (migration 036).** Apply it with `npm run db:push:<env>`; it can go before or after the app from the same release, because neither needs the other. In the read policies `account_read`, `event_read`, `chat_thread_read` and `chat_reads_read` it wraps `auth.uid()` as `(select auth.uid())`, so Postgres works it out once per query and not once per row, and it adds an index for five foreign keys (chat read marks, chat threads, activity log ×2, setup links). Who can read what does not change. It stops with "review migration 036" and changes nothing if one of the four policies is not the one migration 001 or 017 installed. Safe to re-run. Afterwards the performance advisor may list the new indexes as "unused" (information only) until the tables hold enough rows for Postgres to use them; keep them.

**Page behaviour (app only, no migration).** After a refresh the portal shows a loading screen while it checks the saved session, never the sign-in form. If the server cannot be reached it shows "Can't reach your account" with Try again and Sign out, and keeps the session. Sessions are kept per browser tab, so a new tab or a reopened browser still asks the user to sign in. The data is fetched again when the tab regains focus or becomes visible (at most every 30 seconds), when the connection returns, and after saving a client's profile or intake. It is only put on screen when the user is not typing, has no dialog open and has no unsaved changes. There are no live subscriptions apart from the chat. Back closes an open dialog. A training day (`#/training?day=N`), an intake step (`#/intake?step=N`) and the coach's supplement tab (`#/content?section=supplements`) have their own addresses. Back from a client preview into a coach page ends the preview.

**Updating to password reset by email and the daily summary (migrations 037 and 038).** Apply both with `npm run db:push:<env>` BEFORE deploying the app from the same release: the function and the Client access window call the new database functions. The older app keeps working with them in place. 037 stops with "review migration 037" and changes nothing if migration 026 or 027 is missing. It fills in the recovery email of website clients who have finished setup. Then follow the order in section 4c.

**Updating to notifications and "Stay signed in" (migration 039).** Apply it with `npm run db:push:<env>` BEFORE deploying the app from the same release; the older app keeps working with it in place. It stops with "review migration 039" and changes nothing if migration 017 or 022 is missing. It adds tables only the database functions can reach, triggers on messages, records and accounts that queue notifications and never stop or delay a save, and ends an account's sessions when it is paused or archived. "Sign out" still ends only the device it is used on; "Sign out of all devices" is new in Settings. Then follow section 4d. Safe to re-run.

**Updating to the health log (migration 040).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-push` function, which has the new notification text). The older app keeps working with the migration in place. It stops with "review migration 040" and changes nothing if migration 039 is missing. It patches two functions of 039: after any re-run of 039, re-run 040, then 041.

**Updating to the health log switch (migration 041).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. After it the health log is off, also on a database where 040 was already in use; run `npm run health:on:dev` on dev. Production stays off until the steps in section 4e. The older app keeps working with it in place, and an app deployed before the migration shows no health log. It stops with "review migration 041" and changes nothing if 040 is missing. After any re-run of 022, 039 or 040, re-run 041. Safe to re-run: the switch and the wordings stay as they are.

**Updating to the approved consent wording (migration 042).** `npm run db:push:<env>` is enough; the app does not change. It adds version 2 with the words of version 1, no longer marked as a draft. It does not switch the health log on. It stops with "review migration 042" and changes nothing if 041 is missing. Safe to re-run.

**Updating to the Today screen (migration 043).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. The older app keeps working with the migration in place, and an app deployed before the migration shows Home without the card. It adds two tables and a trigger on activity records, and changes no existing row. It stops with "review migration 043" and changes nothing if 010 or 022 is missing. Safe to re-run.

**Updating to reminders (migration 044).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-push` function, which has the reminder texts). The older app keeps working with the migration in place, and an app deployed before the migration shows Settings without reminders. No reminder is sent until a client chooses one. `push:schedule` does not have to run again. It adds two tables, replaces `panda_push_take()` and `push_kick()` of 039 and `day_answer()` of 043, and changes no existing row. It stops with "review migration 044" and changes nothing if 039, 040 or 043 is missing. After any re-run of 039, 040 or 043, re-run 044, then 045. Safe to re-run.

**Updating to the coach overview (migration 045).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-push` function, which has the two new notification texts). The older app keeps working with the migration in place, and an app deployed before the migration shows the earlier client list. `push:keys` and `push:schedule` do not have to run again. It adds three tables, an index and a trigger on clients records, replaces functions of 039, 041 and 044, adds "Clients who stopped logging" to every coach device that has notifications on, and changes no client's data. It stops with "review migration 045" and changes nothing if 041 or 044 is missing. After any re-run of 039, 040, 041 or 044, re-run 045. Safe to re-run.

**Updating to the intake's own answers (migration 046).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-accounts` function, which now accepts a new client without age, height and weight). Database first: without the migration a client cannot save step 1 of the intake in the new app. The older app keeps working with the migration in place. It changes two functions of 023 (`validate_client_intake`, `guard_client_intake`), adds two, and changes no table and no existing row. It stops with "review migration 046" and changes nothing if 025, 026 or 032 is missing. After any re-run of 023, re-run 025, 026, 032 and then 046. Safe to re-run.

**Updating to the short check-in (migration 048).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. Database first: without the migration the new form cannot be sent. The older app keeps working with the migration in place, so a client with an old page open can still send the old form. It adds two functions (`panda_private.checkin_numbers`, `public.panda_checkin_week`) and `panda_private.validate_checkin`, patches `panda_save()`, and changes no table and no existing record. It stops with "review migration 048" and changes nothing if 043 is missing. After any re-run of a migration that replaces `panda_save()`, re-run 048. Safe to re-run.

**Updating to the log of "View as client" (migration 049).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. Database first: without the migration "View as client" does not open in the new app. The older app keeps working with the migration in place, but does not write the log. It adds one table (`panda_private.client_views`) and two functions, and changes nothing that exists. Safe to re-run.

**Updating to orders of returning clients and refunds (migration 050).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-signup` function), then the website. Database first: the new function calls the new database functions. The older app and function keep working with the migration in place. Both switches are off after it (section 4m). It adds four tables without API access, triggers on client records, accounts and signups, and patches `panda_signup_begin` of 026 so that a deleted client can buy again. The history starts empty: earlier changes are not in it, and no access changes. After any re-run of 026, re-run 050. Safe to re-run.

**Updating to credit for another package (migration 051).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (page and `panda-signup`), then the website. The switch is off after it (section 4n). It adds columns to the tables of 050 and works out, for each line in the history of access, which order pays for which days. No access and no package changes. It patches `panda_access_status()`: after any re-run of 022, 041 or 050, re-run 051. Safe to re-run.

**Updating to emails before access ends (migration 052).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (`panda-signup`), then the website. The switch is off after it (section 4o). It adds one table without API access and a second `panda_order_begin` next to the old one, so the older function keeps working. After any re-run of 051, re-run 052. Safe to re-run.

**Updating to the 14-day rule (migration 053).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (page and `panda-signup`), then the website. The switch is off after it (section 4p). It adds one column to `panda_signups` and one to the switches, and a third `panda_order_begin` next to the older ones, so the older function keeps working. After any re-run of 051 or 052, re-run 053. Safe to re-run.

**Updating to the coach's own texts (migration 054).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. Database first: without the migration the texts still reach a client's browser until the coach saves them again. From the migration on, a client's browser no longer receives the sentences for the coach in the notes of plans and supplements, or a hidden article. The coach's older app keeps working in between, but shows the client's part of those notes; reload it after the deploy and the whole notes are back. It adds one trigger, patches `readable()`, and moves the notes that are there: no client gets a notification, and no plan, date or history changes. Texts that are part of the app itself, the same for everybody (the built-in plans and articles in `src/data/`), are not covered. It stops with "review migration 054" and changes nothing if something it needs is missing. After any re-run of 003, 010, 014 or 023, re-run 054. Safe to re-run.

**Updating to meal reminders (migration 055).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` (it also deploys the `panda-push` function, which has the new text, and the service worker, which knows the new address). Database first: without the migration the new app shows no meals and no Ramadan pause. The older app keeps working with the migration in place. No meal reminder is sent until a client chooses one, and reminders that are on stay as they are. `push:keys` and `push:schedule` do not have to run again. It adds three columns to `reminder_settings`, replaces functions of 044 and 045, and changes no existing row. It stops with "review migration 055" and changes nothing if 045 is missing. After any re-run of 044 or 045, re-run 055. A re-run of 045 stops, and changes nothing, while a meal reminder of the last 30 days is on record: first run `delete from panda_private.reminder_sent where kind like 'meal:%';`. Safe to re-run.

**Updating to "no automatic plans" (migration 056).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` right after it; then reload every open coach page. The migration changes no client, plan or template. Between the two steps the older page cannot show a client without a plan, so do both in one go. Re-run 056 after any re-run of 003, 009, 010, 012, 014, 016, 023 to 026, 028, 033, 043, 045, 048 or 055.

**Updating to plans made for one client (migration 057).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>` right after it; then reload every open coach page. The migration changes no client, plan or intake. The older page keeps working with the migration in place, but does not know whose plan a plan is and still asks for a goal weight. It stops with "review migration 057" and changes nothing if 035, 039, 046, 054 or 056 is missing. Re-run 057 after any re-run of 026, 039 or 046. Safe to re-run.

**Updating to the time zone from the client's device (migration 047).** Order: `npm run db:push:<env>`, then `npm run deploy:<env>`. The older app keeps working with the migration in place, and an app deployed before the migration asks nothing. It adds two columns to `panda_accounts` and one function, patches `sync_client_access()` of 022, and changes no existing row. It stops with "review migration 047" and changes nothing if 022 is missing. After any re-run of 022, re-run 047. Safe to re-run.

How it works from then on:

- **The first time a client opens the portal,** the zone of their device is saved on their profile, unless the coach chose one. Clients who already exist and have no zone get it at their next visit. Their days, their reminders and the end of their access then follow that zone; the end can move by the hours between the two zones.
- **In another place** (another clock than the portal's) the client is asked on top of the page: "Use the time of this device" or "Keep the time of my portal". Nothing changes without an answer. "Keep" is remembered for that place for 30 days. A client may also answer this for a zone that the coach chose; the coach can set it again.
- **The last day of access:** a new zone never ends access on the spot. The automatic one waits, and the client who asks for it is sent to the coach.
- A browser that hides its place (UTC) is ignored, and the coach's own preview of a client never saves anything.

**Arabic text awaiting a native speaker's check before launch.** These Arabic strings are drafts, marked DRAFT in the code. They have not been verified:

- The column with the sum on Invoices (`src/js/26-portal.js`): "Amount" → `المبلغ`. It said `الكمية`, which means a quantity.
- The weekly check-in (`AR` in `src/js/25-checkin.js`):
  - "Weekly check-in" → `المتابعة الأسبوعية`
  - "It takes about a minute." → `تستغرق نحو دقيقة.`
  - "Your last 7 days" → `آخر 7 أيام لك`
  - "From what you logged. Nothing to fill in here." → `مما سجّلته. لا شيء تملؤه هنا.`
  - "Meals" → `الوجبات`
  - "Supplements" → `المكملات`
  - "Average steps" → `متوسط الخطوات`
  - "Workouts" → `التمارين`
  - "Weight" → `الوزن`
  - "Feeling" → `الشعور`
  - "Not logged" → `لم يُسجَّل`
  - "Not planned" → `غير مخطط`
  - "{a} of {b} meals logged" → `الوجبات المسجلة: {a} من {b}`
  - "Logged on {n} of 7 days" → `أيام التسجيل: {n} من 7`
  - "{a} of {b}" → `{a} من {b}`
  - "{n} planned" → `المخطط: {n}`
  - "kg" → `كغ`
  - "{n} kg since the week before" → `{n} كغ مقارنة بالأسبوع السابق`
  - "Same as the week before" → `كما في الأسبوع السابق`
  - "Loading your numbers…" → `جار تحميل أرقامك…`
  - "The numbers could not be loaded. You can still send your check-in." → `تعذّر تحميل الأرقام. لا يزال بإمكانك إرسال متابعتك.`
  - "The numbers could not be loaded." → `تعذّر تحميل الأرقام.`
  - "Try again" → `حاول مرة أخرى`
  - "Your numbers from the daily log are in your coaching portal." → `أرقامك من السجل اليومي متاحة في بوابتك التدريبية.`
  - "How do you feel this week?" → `كيف تشعر هذا الأسبوع؟`
  - "Great" → `ممتاز`
  - "Good" → `جيد`
  - "Okay" → `لا بأس`
  - "Tired" → `متعب`
  - "Struggling" → `أواجه صعوبة`
  - "Your weight today · kg · optional" → `وزنك اليوم · كغ · اختياري`
  - "Photos · optional" → `الصور · اختيارية`
  - "A photo is saved in Progress at once." → `تُحفظ الصورة في التقدم فوراً.`
  - "Front" → `أمامية`
  - "Side" → `جانبية`
  - "Back" → `خلفية`
  - "Other" → `أخرى`
  - "Add" → `أضف`
  - "Change" → `تغيير`
  - "Remove" → `إزالة`
  - "Saving…" → `جار الحفظ…`
  - "Remove this photo? It also leaves Progress." → `هل تريد إزالة هذه الصورة؟ ستُزال من التقدم أيضاً.`
  - "Photo saved." → `حُفظت الصورة.`
  - "Photo removed." → `أُزيلت الصورة.`
  - "This photo could not be saved. Try again." → `تعذّر حفظ هذه الصورة. حاول مرة أخرى.`
  - "Anything your coach should know? · optional" → `هل هناك ما يجب أن يعرفه مدربك؟ · اختياري`
  - "Send check-in" → `أرسل المتابعة`
  - "Check-in sent. Your coach will answer here." → `أُرسلت المتابعة. سيرد مدربك هنا.`
  - "What you fill in is saved as you go." → `يُحفظ ما تملؤه أولاً بأول.`
  - "Saved" → `تم الحفظ`
  - "Not saved yet. It is kept on this device." → `لم يُحفظ بعد. النسخة محفوظة على هذا الجهاز.`
  - "Your unfinished check-in is back." → `استعدنا متابعتك غير المكتملة.`
  - "Your earlier answers are in the note." → `إجاباتك السابقة موجودة في الملاحظة.`
  - "Choose how you feel." → `اختر كيف تشعر.`
  - "Enter a weight from 20 to 400 kg." → `أدخل وزناً من 20 إلى 400 كغ.`
  - "You are viewing the client’s page. Only the client can send a check-in." → `أنت تعرض صفحة العميل. لا يمكن إرسال المتابعة إلا من العميل.`
  - "Sent" → `أُرسلت`
  - "Your coach has not answered yet." → `لم يرد مدربك بعد.`
  - "Your coach answered" → `ردّ مدربك`
  - "What you sent" → `ما أرسلته`
  - "Earlier check-ins" → `المتابعات السابقة`
  - "Week of {d}" → `أسبوع {d}`
  - "Answered" → `تم الرد`
  - "Waiting for your coach" → `بانتظار مدربك`
  - "Open" → `فتح`
  - "Note" → `ملاحظة`
  - "No note" → `لا توجد ملاحظة`
  - "Photos" → `الصور`
  - "Check-ins" → `المتابعات`
  - "Check-in not found" → `لم يتم العثور على المتابعة`
  - "It may have been removed." → `ربما أُزيلت.`
  - "{a} of {b} waiting" → `{a} من {b} بالانتظار`
  - "This week" → `هذا الأسبوع`
  - "Last week" → `الأسبوع الماضي`
  - "Loading the numbers…" → `جار تحميل الأرقام…`
  - "What the client wrote" → `ما كتبه العميل`
  - "All answers" → `كل الإجابات`
  - "No photos this week." → `لا توجد صور هذا الأسبوع.`
  - "No earlier photo" → `لا توجد صورة سابقة`
  - "Before" → `سابقاً`
  - "Health changes" → `التغيّرات الصحية`
  - "No health changes since the last check-in." → `لا تغيّرات صحية منذ المتابعة السابقة.`
  - "Loading the health log…" → `جار تحميل السجل الصحي…`
  - "The health log could not be loaded. This does not mean it is empty." → `تعذّر تحميل السجل الصحي. لا يعني ذلك أنه فارغ.`
  - "Open the health log" → `فتح السجل الصحي`
  - "Last check-in and your reply" → `المتابعة السابقة وردّك`
  - "Your reply" → `ردّك`
  - "The client sees this." → `يراه العميل.`
  - "Private note · only you can see it" → `ملاحظة خاصة · لا يراها غيرك`
  - "Send reply" → `أرسل الرد`
  - "Save changes" → `حفظ التغييرات`
  - "Write a reply first." → `اكتب رداً أولاً.`
  - "Reply sent. This is the next check-in." → `أُرسل الرد. هذه هي المتابعة التالية.`
  - "Reply sent. No check-in is waiting." → `أُرسل الرد. لا توجد متابعات بالانتظار.`
  - "Your reply is changed." → `تم تعديل ردّك.`
  - "Client" → `العميل`
  - "Week" → `الأسبوع`
  - "Status" → `الحالة`
  - "Review" → `مراجعة`
  - "View" → `عرض`
  - "Waiting for you" → `بانتظارك`
  - "No check-ins yet." → `لا توجد متابعات بعد.`
- The question about the time zone (migration 047, `ZONE_AR` in `src/js/24-account-ui.js`):
  - "Are you in another time zone?" → `هل أنت في منطقة زمنية أخرى؟`
  - "This device:" → `هذا الجهاز:`
  - "Your portal:" → `بوابتك:`
  - "Your days, your reminders and the end of your access follow the time of your portal." → `أيامك وتذكيراتك ونهاية وصولك تتبع توقيت بوابتك.`
  - "Use the time of this device" → `استخدم توقيت هذا الجهاز`
  - "Keep the time of my portal" → `أبقِ توقيت بوابتي`
  - "Your portal now uses the time of this device." → `تستخدم بوابتك الآن توقيت هذا الجهاز.`
  - "Your portal keeps its time." → `تحتفظ بوابتك بتوقيتها.`
- The intake consent statement and note (migration 032 and `src/js/25-intake.js`), plus the coach's consent lines (INTAKE-DESIGN.md §1.10).
- The loading, "Can't reach your account" and "Not up to date · retry" strings (the last dictionary block in `src/js/24-account-ui.js`).
- "Photos are available in your coaching portal." (demo mode, `PHOTOS_OFF` in `src/js/26-portal.js`).
- The two password errors on the setup page (last dictionary block in `src/js/24-account-ui.js`): "This password has appeared in a data breach. Please choose a different one." → `ظهرت كلمة المرور هذه في تسريب بيانات. يُرجى اختيار كلمة مرور مختلفة.`; "Use a password with 12–128 characters." and "Use 12–128 characters for your password." → `استخدم كلمة مرور من 12 إلى 128 حرفاً.`
- Counts (`counted` in `src/js/26-portal.js`). Arabic nouns change form with the number, so these are written "noun: number" (for example `الأسابيع المتبقية: 1` for "1 week remaining"), which stays correct for every number. The nouns: `الحصص المخصصة` (servings assigned), `الوصفات` (recipes), `الحصص` (servings), `وصفات اختارها المدرب` (coach-selected recipes), `الخطوات` (steps), `الجلسات في الأسبوع` (sessions per week), `الأسابيع المتبقية` (weeks remaining), `الأيام في الأسبوع` (days per week), `أيام التدريب` (training days), `التمارين` (exercises), `أنواع الأيام` (day variants), `الأسابيع` (weeks), `العملاء المخصصون` (assigned clients), `الوجبات` (meals), `الأيام` (days), `الساعات` (hours), `الفصول` (chapters), `الجلسات المخططة` (planned sessions), `المقاطع` (blocks), `الحركات` (moves); and `المدة بالأسابيع` ("N week programme", "N week plan"). In the same style: `الأدلة المنشورة: N · الموضوعات: N` (education page), `أطعمة تحتاج إلى قيمة الألياف: N` (coach food page), and in `src/js/09-i18n.js` `التمارين المطابقة: N`, `القياسات المسجلة: N` and `الأقسام المكتملة: N من N`.
- The profile and contact captions, now without the sentence about chat: "Support details are set by your coach." → `يحدد مدربك بيانات الدعم.`, on the contact card `يحدد مدربك بيانات التواصل.`
- The progress chart caption for packages without check-ins: "Your recorded trend." → `اتجاه قياساتك المسجلة.`
- The message after access has ended, when the coach has no contact details (`src/js/24-account-ui.js`): "You can reach us through our website:" → `يمكنك التواصل معنا عبر موقعنا:`.
- The meal and food windows, the grocery list and the notifications window (same dictionary block in `src/js/24-account-ui.js`):
  - "Quantities for one planned meal" → `كميات لوجبة واحدة مخططة`
  - "Open an ingredient to compare its planned portion with the food reference." → `افتح أحد المكونات لمقارنة حصته المخططة بمرجع الطعام.`
  - "The photograph illustrates the meal. Use the ingredient quantities and preparation state in your plan." → `الصورة توضيحية للوجبة. اتبع كميات المكونات وطريقة التحضير المحددة في خطتك.`
  - "Follow the preparation method assigned by your coach." → `اتبع طريقة التحضير التي حددها مدربك.`
  - "Prepare the oats with water; serve the yoghurt and banana alongside. Weigh oats dry." → `حضّر الشوفان بالماء، وقدّم الزبادي والموز إلى جانبه. زِن الشوفان وهو جاف.`
  - "Weigh the rice uncooked. Prepare and portion the chicken and vegetables consistently. Season to preference." → `زِن الأرز قبل الطهي. حضّر الدجاج والخضروات وقسّمها بالطريقة نفسها في كل مرة. تبّل حسب رغبتك.`
  - "Serve the yoghurt with the weighed almonds. Report any food preference or allergy before using this example." → `قدّم الزبادي مع اللوز الموزون. أبلغ مدربك بأي تفضيل غذائي أو حساسية قبل استخدام هذا المثال.`
  - "Prepare the salmon and sweet potato and serve with vegetables. The photograph is a serving illustration." → `حضّر السلمون والبطاطا الحلوة وقدّمهما مع الخضروات. الصورة توضيحية للتقديم.`
  - "Energy composition" → `تركيب الطاقة`
  - "No energy split is available for this reference." → `لا يتوفر توزيع الطاقة لهذا المرجع.`
  - "Back to meal" → `العودة إلى الوجبة`
  - "All foods" → `كل الأطعمة`
  - "recipe ingredients" → `مكونات الوصفات`
  - "Values scale directly with the weighed or measured amount." → `تتغير القيم بما يتناسب مع الكمية الموزونة أو المقاسة.`
  - "This reference uses counted portions. Gram weights are not available for this item." → `يعتمد هذا المرجع على عدد القطع. الوزن بالغرام غير متاح لهذا الصنف.`
  - "Nutrient" → `العنصر الغذائي`
  - "Carbohydrate" → `الكربوهيدرات`
  - "Not available" → `غير متاح`
  - "Per 100 ml" → `لكل 100 مل`
  - "Energy = protein × 4 + carbohydrate × 4 + fat × 9. Unknown fibre is left blank in calculations, not treated as a known zero." → `الطاقة = البروتين × 4 + الكربوهيدرات × 4 + الدهون × 9. تُترك الألياف غير المعروفة فارغة في الحسابات ولا تُعد صفراً.`
  - "Reference & preparation notes" → `ملاحظات المرجع والتحضير`
  - "Released food reference. Values vary by brand and preparation." → `مرجع غذائي منشور. تختلف القيم حسب العلامة التجارية والتحضير.`
  - "Reviewed by your coach." → `راجعه مدربك.`
  - "Food values vary by brand and preparation." → `تختلف القيم الغذائية حسب العلامة التجارية والتحضير.`
  - "Use the raw, cooked or count-based state specified in the food name and meal instructions. Where a preparation state is not specified, ask your coach before changing the portion." → `اعتمد حالة الطعام (نيئ أو مطبوخ أو بالعدد) المذكورة في اسم الطعام وتعليمات الوجبة. إذا لم تُذكر حالة التحضير، فاسأل مدربك قبل تغيير الحصة.`
  - "Preparation states and count-based units are retained from the food database. Check your cupboard and package sizes before shopping." → `حالات التحضير ووحدات العدد مأخوذة من قاعدة بيانات الأطعمة. راجع ما لديك في المنزل وأحجام العبوات قبل التسوق.`
  - "Your next steps" → `خطواتك التالية`
  - "You’re up to date" → `لا توجد خطوات معلقة`
  - "There are no due check-ins or unfinished setup steps to complete." → `لا توجد متابعات مستحقة أو خطوات إعداد غير مكتملة.`
  - "There are no unfinished setup steps to complete." → `لا توجد خطوات إعداد غير مكتملة.`
- On the contact page, for packages without check-ins: "Use Messages for private conversations with your coach. Your plans and progress remain in their own sections." → `استخدم الرسائل للمحادثات الخاصة مع مدربك. تبقى خططك وتقدمك في أقسامها.`
- The parts of the meal and food windows with numbers or names in them (`src/js/26-portal.js`, "DRAFT"): "Protein / Carbs / Fat / Fiber N g" → `البروتين N غ`, `الكربوهيدرات N غ`, `الدهون N غ`, `الألياف N غ`; "Selected · 80 g" and "Reference · 100 g" → `الكمية المختارة · 80 غ`, `الحصة المرجعية · 100 غ`; "Fibre: not available for every ingredient. Energy is calculated from protein, carbohydrate and fat." → `الألياف: غير متاحة لكل المكونات. تُحسب الطاقة من البروتين والكربوهيدرات والدهون.`; the photo description "NAME · serving illustration" → `NAME · صورة توضيحية للتقديم`; for screen readers "Nutrition facts for NAME, 80 g" → `القيم الغذائية: NAME، 80 غ`, and in `src/js/09-i18n.js` "Protein N percent of calculated energy, …" → `من الطاقة المحسوبة: البروتين N٪، الكربوهيدرات N٪، الدهون N٪`; the unit "Prawns" → `حبة روبيان`; in the nutrition PDF "Targets and planned totals are separate. Fibre total: not available for every ingredient." → `الأهداف وإجماليات الخطة منفصلة. إجمالي الألياف: غير متاح لكل المكونات.`, and in the grocery list "… one complete day. Multiply quantities only for the number of days you will repeat this variant." → `يوم كامل واحد. اضرب الكميات فقط في عدد الأيام التي ستكرر فيها هذا اليوم.`
- The coach's overview (`AR` in `src/js/25-overview.js`, migration 045):
  - "All" → `الكل`
  - "Not logging" → `لا يسجّل`
  - "Logging, but behind" → `يسجّل لكنه متأخر`
  - "Slipping" → `يتراجع`
  - "On track" → `على المسار`
  - "New" → `جديد`
  - "Nothing planned" → `لا شيء مخطط`
  - "Has not signed in yet" → `لم يسجّل الدخول بعد`
  - "Still being set up" → `ما زال قيد الإعداد`
  - "Starts on" → `يبدأ في`
  - "First 7 days" → `أول 7 أيام`
  - "No log yet" → `لا يوجد تسجيل بعد`
  - "Days without a log" → `أيام بلا تسجيل`
  - "No log yesterday" → `لا يوجد تسجيل أمس`
  - "Last log" → `آخر تسجيل`
  - "No log in the last 30 days" → `لا يوجد تسجيل خلال آخر 30 يوماً`
  - "Average" → `المتوسط`
  - "Days logged" → `أيام مسجّلة`
  - "Last 7 days" → `آخر 7 أيام`
  - "no log" → `بلا تسجيل`
  - "not counted" → `غير محسوب`
  - "Open" → `فتح`
  - "Message" → `رسالة`
  - "Add WhatsApp number" → `إضافة رقم واتساب`
  - "Check-in to review" → `متابعة تنتظر المراجعة`
  - "Search clients…" → `ابحث عن عميل…`
  - "Search clients" → `البحث عن العملاء`
  - "No clients match." → `لا يوجد عملاء مطابقون.`
  - "Show all" → `عرض الكل`
  - "paused" → `موقوف`
  - "archived" → `مؤرشف`
  - "expired" → `منتهي`
  - "The overview could not be loaded." → `تعذّر تحميل النظرة العامة.`
  - "Try again" → `إعادة المحاولة`
  - "Could not be refreshed. Shown as of" → `تعذّر التحديث. معروض كما كان في`
  - "Say hello and see how they are doing." → `ألقِ التحية واطمئن عليه.`
  - "Checking who stopped logging…" → `جار التحقق ممن توقف عن التسجيل…`
  - "Needs you today" → `يحتاجونك اليوم`
  - "Nobody needs you today." → `لا أحد يحتاجك اليوم.`
  - "See all clients" → `عرض كل العملاء`
  - "Check-in reviews" → `مراجعات المتابعة`
  - "Waiting for you" → `بانتظارك`
  - "All reviewed" → `تمت مراجعة الكل`
  - "More" → `المزيد`
  - "Health answer to check" → `إجابة صحية تحتاج مراجعة`
  - "No log for {n} days" → `أيام بلا تسجيل: {n}`
  - "Behind: {n}% this week" → `متأخر: {n}% هذا الأسبوع`
  - "Slipping: {n}% this week" → `يتراجع: {n}% هذا الأسبوع`
  - "On track: {n}% this week" → `على المسار: {n}% هذا الأسبوع`
  - "Access ends today" → `ينتهي الوصول اليوم`
  - "Access ends tomorrow" → `ينتهي الوصول غداً`
  - "Access ends in {n} days" → `أيام حتى انتهاء الوصول: {n}`
  - "Red" → `أحمر`
  - "Yellow" → `أصفر`
  - "Green" → `أخضر`
  - "Grey" → `رمادي`
  - "ends" → `تنتهي في`
  - "ended" → `انتهت في`
  - "no end date" → `بدون تاريخ انتهاء`
  - "Active" → `نشط`
  - "Paused" → `موقوف`
  - "Archived" → `مؤرشف`
  - "Checking…" → `جار التحقق…`
  - "Checking the last 7 days…" → `جار التحقق من آخر 7 أيام…`
  - "Needs you" → `يحتاجونك`
  - "Show" → `عرض`
  - "No clients yet." → `لا يوجد عملاء بعد.`
  - "The plans ask for nothing to log" → `الخطط لا تطلب تسجيل شيء`
  - "The intake and the profile differ" → `الاستبيان والملف مختلفان`
  - "Intake not finished" → `لم يكتمل الاستبيان`
  - "Intake to check" → `استبيان بانتظار المراجعة`
  - "Intake checked, make active" → `راجعت الاستبيان، فعّل العميل`
  - "Make active" → `تفعيل العميل`
  - "The client is active now." → `العميل نشط الآن.`
  - "Fill in what is missing. An active client needs these numbers." → `املأ ما ينقص. يحتاج العميل النشط إلى هذه الأرقام.`
  - "The client answered yes to a health question. Read the answers before you continue." → `أجاب العميل بنعم على سؤال صحي. اقرأ الإجابات قبل المتابعة.`
  - "Read the answers" → `قراءة الإجابات`
  - "This client has no intake to check now." → `لا يوجد استبيان للمراجعة لهذا العميل الآن.`
- The coach's orders, refunds and history of access (`AR` in `src/js/25-access.js`, migration 050). The words for days follow the Arabic number forms:
  - "Orders and refunds waiting for you" → `طلبات ومبالغ مستردة بانتظارك`
  - "Order" → `الطلب`
  - "Refund" → `استرداد`
  - "Lost dispute" → `نزاع خاسر`
  - "Decide" → `اتخاذ قرار`
  - "Waiting for the website to make the account. This takes about 10 minutes." → `بانتظار أن ينشئ الموقع الحساب. يستغرق ذلك نحو 10 دقائق.`
  - "The email is only the contact email of a client. Is it the same person?" → `البريد هو بريد التواصل لأحد العملاء فقط. هل هو الشخص نفسه؟`
  - "The email belongs to more than one client." → `البريد يخص أكثر من عميل.`
  - "This client is archived." → `هذا العميل مؤرشف.`
  - "This client has another package." → `لدى هذا العميل باقة أخرى.`
  - "This client has no end date." → `ليس لهذا العميل تاريخ انتهاء.`
  - "You took this order back. Where does it belong?" → `لقد تراجعت عن هذا الطلب. إلى من ينتمي؟`
  - "Name on the order" → `الاسم في الطلب`
  - "Email on the order" → `البريد في الطلب`
  - "Bought" → `تم شراء`
  - "Paid" → `المدفوع`
  - "Refunded so far" → `المسترد حتى الآن`
  - "days" → `أيام`
  - "of" → `من`
  - "What should happen?" → `ماذا يجب أن يحدث؟`
  - "Add the days to a client" → `إضافة الأيام إلى عميل`
  - "It is a new client" → `إنه عميل جديد`
  - "The website makes the account and sends the setup email." → `ينشئ الموقع الحساب ويرسل بريد الإعداد.`
  - "Nothing to add" → `لا شيء لإضافته`
  - "For example when you already added the days yourself." → `مثلاً إذا أضفت الأيام بنفسك.`
  - "Last day now" → `آخر يوم الآن`
  - "Last day after this" → `آخر يوم بعد ذلك`
  - "Not started yet" → `لم يبدأ بعد`
  - "The package stays" → `تبقى الباقة`
  - "Change it on the client’s page if needed." → `غيّرها في صفحة العميل عند الحاجة.`
  - "This client stays paused." → `يبقى هذا العميل موقوفاً.`
  - "This client stays archived." → `يبقى هذا العميل مؤرشفاً.`
  - "This client had no end date. Adding the days sets one." → `لم يكن لهذا العميل تاريخ انتهاء. إضافة الأيام تحدد تاريخاً.`
  - "Money back" → `المبلغ المسترد`
  - "Days in this order" → `أيام هذا الطلب`
  - "Days not used yet" → `أيام لم تُستخدم بعد`
  - "Days to take back" → `الأيام التي تُسترجع`
  - "The suggestion is the same share of the days as of the money." → `الاقتراح هو نفس نسبة المال من الأيام.`
  - "Access never ends before midnight today." → `لا ينتهي الوصول قبل منتصف ليل اليوم.`
  - "Take back the days" → `استرجاع الأيام`
  - "Leave the access as it is" → `ترك الوصول كما هو`
  - "History of access" → `سجل الوصول`
  - "Add days" → `إضافة أيام`
  - "Change the last day" → `تغيير آخر يوم`
  - "Undo the last change" → `التراجع عن آخر تغيير`
  - "What" → `ماذا`
  - "Days" → `الأيام`
  - "Last day" → `آخر يوم`
  - "Website" → `الموقع`
  - "undone" → `تم التراجع`
  - "Order added" → `إضافة طلب`
  - "Refund: days taken back" → `استرداد: أيام مسترجعة`
  - "Some days that are left have no recorded payment." → `بعض الأيام المتبقية ليس لها دفعة مسجلة.`
  - "The days that are left were paid in another currency." → `الأيام المتبقية دُفعت بعملة أخرى.`
  - "This order has no price." → `ليس لهذا الطلب سعر.`
  - "A refund of this client waits for you. Decide about it first." → `استرداد لهذا العميل بانتظارك. قرّر بشأنه أولاً.`
  - "That is more than ten years. Check the amount." → `هذا أكثر من عشر سنوات. تحقق من المبلغ.`
  - "How should it start?" → `كيف يجب أن تبدأ؟`
  - "Start today with credit" → `البدء اليوم مع رصيد`
  - "What was paid for the days that are left becomes days of the new package." → `ما دُفع مقابل الأيام المتبقية يصبح أياماً في الباقة الجديدة.`
  - "Start after the days that are left" → `البدء بعد الأيام المتبقية`
  - "Only add the days" → `إضافة الأيام فقط`
  - "The package does not change." → `لا تتغير الباقة.`
  - "Paid for the days that are left" → `المدفوع مقابل الأيام المتبقية`
  - "Type 0 for free or test days." → `اكتب 0 للأيام المجانية أو التجريبية.`
  - "Days that are left" → `الأيام المتبقية`
  - "Credit" → `الرصيد`
  - "Days for the credit" → `أيام مقابل الرصيد`
  - "First day" → `اليوم الأول`
  - "Package after this" → `الباقة بعد ذلك`
  - "Type what the client paid for the days that are left." → `اكتب ما دفعه العميل مقابل الأيام المتبقية.`
  - "This could not be counted. Close this window and try again." → `تعذر الحساب. أغلق هذه النافذة وحاول مرة أخرى.`
  - "Next package" → `الباقة التالية`
  - "Switch now" → `التبديل الآن`
  - "The next package starts today. What was paid for the days before it becomes days of that package." → `تبدأ الباقة التالية اليوم. ما دُفع مقابل الأيام التي قبلها يصبح أياماً في تلك الباقة.`
  - "Switched to the next package" → `التبديل إلى الباقة التالية`
  - "The next package began" → `بدأت الباقة التالية`
  - "credit" → `رصيد`
  - "Automatic" → `تلقائي`
  - "Starts by itself" → `يبدأ تلقائياً`
  - "If this client has not chosen a password by then." → `إذا لم يختر هذا العميل كلمة مرور حتى ذلك اليوم.`
  - "Started by itself 14 days after the payment" → `بدأ تلقائياً بعد 14 يوماً من الدفع`
  - "Days added by you" → `أيام أضفتها`
  - "Last day changed" → `تغيير آخر يوم`
  - "Change undone" → `تم التراجع عن تغيير`
  - "Order moved to another client" → `نُقل الطلب إلى عميل آخر`
  - "Order moved here" → `نُقل الطلب إلى هنا`
  - "No changes yet." → `لا توجد تغييرات بعد.`
  - "Nothing is erased here. Only you see this list." → `لا يُمحى شيء هنا. أنت وحدك ترى هذه القائمة.`
  - "Orders of this client" → `طلبات هذا العميل`
  - "Move to another client" → `نقل إلى عميل آخر`
  - "Starts with the first password" → `يبدأ مع أول كلمة مرور`
  - "The days this client has not used go, and the other client gets all days of the order." → `تُزال الأيام التي لم يستخدمها هذا العميل، ويحصل العميل الآخر على كل أيام الطلب.`
  - "Move the order" → `نقل الطلب`
  - "How many days?" → `كم يوماً؟`
  - "New last day of access" → `آخر يوم جديد للوصول`
  - "Undo the last change? The last day goes back to what it was before." → `التراجع عن آخر تغيير؟ يعود آخر يوم إلى ما كان عليه.`
  - "Access saved." → `تم حفظ الوصول.`
  - "This changed in the meantime. Look again before you change it." → `تغيّر هذا في الأثناء. راجعه مرة أخرى قبل التغيير.`
  - "This client has no end date. Choose the last day of access first." → `ليس لهذا العميل تاريخ انتهاء. اختر آخر يوم للوصول أولاً.`
  - "Choose the other client." → `اختر العميل الآخر.`
  - "Another order of this client has not begun yet. Move that order first." → `هناك طلب آخر لهذا العميل لم يبدأ بعد. انقل ذلك الطلب أولاً.`
  - "Another order of this client has not begun yet. Take back fewer days, or move that order first." → `هناك طلب آخر لهذا العميل لم يبدأ بعد. استرجع أياماً أقل أو انقل ذلك الطلب أولاً.`
- The coach's page of one client, and the package on "My profile" (`AR` in `src/js/25-client.js`). On the page of `src/js/26-portal.js`: "Your answers" → `إجاباتك`, "WhatsApp number (optional) · with country code" → `رقم واتساب (اختياري) · مع رمز الدولة` and "Enter the WhatsApp number with its country code, for example +971 50 123 4567." → `أدخل رقم واتساب مع رمز الدولة، مثل +971 50 123 4567.`
  - "Next package" → `الباقة التالية` (migration 051)
  - "Starts on" → `يبدأ في` (migration 051)
  - "Client page" → `صفحة العميل`
  - "Choose a client" → `اختر عميلاً`
  - "Open a client from the Overview or the Clients page." → `افتح عميلاً من النظرة العامة أو صفحة العملاء.`
  - "Clients" → `العملاء`
  - "Contact" → `التواصل`
  - "Package and access" → `الباقة والوصول`
  - "Scores" → `النتائج`
  - "Intake" → `الاستبيان`
  - "Health issues" → `المشكلات الصحية`
  - "Check-ins" → `المتابعات`
  - "Progress" → `التقدم`
  - "Photos" → `الصور`
  - "Messages" → `الرسائل`
  - "Invoices" → `الفواتير`
  - "Private notes" → `ملاحظات خاصة`
  - "Loading…" → `جار التحميل…`
  - "This part could not be loaded." → `تعذّر تحميل هذا الجزء.`
  - "Try again" → `إعادة المحاولة`
  - "Only available for online accounts." → `متاح للحسابات المتصلة فقط.`
  - "Login and recovery email" → `تسجيل الدخول وبريد الاسترداد`
  - "Contact email" → `بريد التواصل`
  - "Recovery email" → `بريد الاسترداد`
  - "WhatsApp number" → `رقم واتساب`
  - "Location" → `الموقع`
  - "Time zone" → `المنطقة الزمنية`
  - "Not set" → `غير محدد`
  - "None: this client cannot reset a password by email" → `لا يوجد: لا يمكن لهذا العميل إعادة تعيين كلمة المرور بالبريد`
  - "Package" → `الباقة`
  - "Includes" → `تشمل`
  - "Status" → `الحالة`
  - "Coaching dates" → `فترة التدريب`
  - "Access ends on" → `ينتهي الوصول في`
  - "No end date" → `بدون تاريخ انتهاء`
  - "Days left" → `الأيام المتبقية`
  - "Last day of access" → `آخر يوم للوصول`
  - "Access has ended" → `انتهى الوصول`
  - "Check-in day" → `يوم المتابعة`
  - "Training plans" → `خطط التدريب`
  - "Cardio" → `الكارديو`
  - "Nutrition plan" → `خطة التغذية`
  - "Recipes" → `الوصفات`
  - "Supplement plan" → `خطة المكملات`
  - "Weekly check-in with your coach" → `متابعة أسبوعية مع المدرب`
  - "Measurements and progress photos" → `القياسات وصور التقدم`
  - "Activity and habits" → `النشاط والعادات`
  - "Education hub" → `مركز التعلم`
  - "Coaching roadmap" → `خارطة التدريب`
  - "Exercise library" → `مكتبة التمارين`
  - "Messages with your coach" → `الرسائل مع المدرب`
  - "Average, 7 days" → `متوسط 7 أيام`
  - "Average, 30 days" → `متوسط 30 يوماً`
  - "Days logged" → `أيام مسجّلة`
  - "Last 30 days, by day" → `آخر 30 يوماً، يوماً بيوم`
  - "Every day as a table" → `كل يوم في جدول`
  - "Day" → `اليوم`
  - "Score" → `النتيجة`
  - "Busy Day" → `يوم مزدحم`
  - "Nothing to show yet. Scores start with the first finished day." → `لا شيء لعرضه بعد. تبدأ النتائج مع أول يوم مكتمل.`
  - "A day without a log counts as 0%. Days on which the plans ask for nothing are left out." → `اليوم بلا تسجيل يُحسب 0%. الأيام التي لا تطلب فيها الخطط شيئاً لا تُحسب.`
  - "Now" → `الآن`
  - "History" → `السجل السابق`
  - "Training" → `التدريب`
  - "Nutrition" → `التغذية`
  - "Supplements" → `المكملات`
  - "Plan" → `الخطة`
  - "From" → `من`
  - "Until" → `حتى`
  - "Current" → `الحالية`
  - "Not recorded" → `غير مسجّل`
  - "None" → `لا يوجد`
  - "Edit plan" → `تعديل الخطة`
  - "Change plans" → `تغيير الخطط`
  - "Individual plan" → `خطة فردية`
  - "Dates are kept from the day this page was added." → `تُحفظ التواريخ منذ إضافة هذه الصفحة.`
  - "Week" → `الأسبوع`
  - "Weight" → `الوزن`
  - "Feeling" → `الشعور`
  - "Not logged" → `لم يُسجَّل`
  - "No check-ins yet." → `لا توجد متابعات بعد.`
  - "Review" → `مراجعة`
  - "View" → `عرض`
  - "reviewed" → `تمت المراجعة`
  - "submitted" → `مُرسلة`
  - "Date" → `التاريخ`
  - "Measurements" → `القياسات`
  - "No measurements yet." → `لا توجد قياسات بعد.`
  - "No progress photos yet." → `لا توجد صور تقدم بعد.`
  - "No messages yet." → `لا توجد رسائل بعد.`
  - "Open the conversation" → `فتح المحادثة`
  - "The newest messages. Opening this page does not mark them as read." → `أحدث الرسائل. فتح هذه الصفحة لا يجعلها مقروءة.`
  - "You" → `أنت`
  - "Client" → `العميل`
  - "No invoices yet." → `لا توجد فواتير بعد.`
  - "Invoice" → `الفاتورة`
  - "Amount" → `المبلغ`
  - "Edit" → `تعديل`
  - "Print / PDF" → `طباعة / PDF`
  - "Only you can see these notes. They are never sent to the client." → `أنت وحدك ترى هذه الملاحظات. لا تُرسل إلى العميل أبداً.`
  - "Notes about this client" → `ملاحظات عن هذا العميل`
  - "Save private notes" → `حفظ الملاحظات الخاصة`
  - "Private notes saved." → `تم حفظ الملاحظات الخاصة.`
  - "Notes from check-in reviews" → `ملاحظات من مراجعات المتابعة`
  - "Edit supplements for this client" → `تعديل مكملات هذا العميل`
  - "Calories and macros" → `السعرات والمغذيات`
  - "Check-ins and progress" → `المتابعات والتقدم`
  - "Health and intake" → `الصحة والاستبيان`
  - "Contact, messages, invoices and login" → `التواصل والرسائل والفواتير وتسجيل الدخول`
  - "Only you see these" → `أنت وحدك تراها`
  - "You are viewing the portal of" → `أنت تعرض بوابة`
  - "You can look at everything. Nothing can be changed here." → `يمكنك رؤية كل شيء. لا يمكن تغيير أي شيء هنا.`
  - "Back to coach" → `العودة إلى المدرب`
  - "Add a measurement" → `إضافة قياس`
  - "Add a photo" → `إضافة صورة`
  - "Viewed as this client" → `مرات عرض البوابة كهذا العميل`
  - "Not opened yet." → `لم تُفتح بعد.`
  - "When" → `متى`
  - "Who" → `من`
  - "Only you see this list." → `أنت وحدك ترى هذه القائمة.`
  - "Last check-in" → `آخر متابعة`
  - "No plan yet" → `لا توجد خطة بعد`
  - "Edit profile" → `تعديل الملف`
  - "Targets and check-in day" → `الأهداف ويوم المتابعة`
  - "Edit targets" → `تعديل الأهداف`
  - "Profile" → `الملف`
  - "Age" → `العمر`
  - "Sex" → `الجنس`
  - "Height" → `الطول`
  - "Goal weight" → `الوزن المستهدف`
  - "Goal" → `الهدف`
  - "Occupation" → `المهنة`
  - "Activity level" → `مستوى النشاط`
  - "Food preferences" → `تفضيلات الطعام`
  - "Allergies" → `الحساسية`
  - "Limitations" → `القيود`
  - "Training days per week" → `أيام التدريب في الأسبوع`
  - "Daily steps" → `الخطوات اليومية`
  - "Cardio minutes" → `دقائق الكارديو`
  - "Cardio days per week" → `أيام الكارديو في الأسبوع`
  - "See the portal as this client" → `عرض البوابة كما يراها العميل`
  - "The newest 12 are shown. See the portal as this client for all of them." → `تظهر أحدث 12 صورة. افتح البوابة لرؤيتها كلها.`
  - "Choose a plan" → `اختيار خطة`
- Reminders (`AR` in `src/js/25-reminders.js`, migrations 044 and 055):
  - "After two quiet days you may get one friendly hello." → `بعد يومين هادئين قد تصلك تحية لطيفة واحدة.`
  - "Reminders" → `التذكيرات`
  - "Supplements" → `المكملات`
  - "Steps" → `الخطوات`
  - "Finish today’s log" → `إكمال سجل اليوم`
  - "Weekly check-in" → `المتابعة الأسبوعية`
  - "On your check-in day" → `في يوم متابعتك`
  - "Choose what you would like a friendly reminder for, and when." → `اختر ما تود أن نذكّرك به بلطف، ومتى.`
  - "At most 2 a day, never between 22:00 and 07:00, and none for what is already done." → `تذكيران في اليوم كحد أقصى، ولا شيء بين 22:00 و07:00، ولا تذكير بما أنجزته.`
  - "Time" → `الوقت`
  - "Your time zone:" → `منطقتك الزمنية:`
  - "Turn on notifications on this device first. Then you can choose friendly reminders here." → `فعّل الإشعارات على هذا الجهاز أولاً، ثم يمكنك اختيار تذكيرات لطيفة هنا.`
  - "Reminders arrive only on devices where notifications are on." → `تصل التذكيرات فقط إلى الأجهزة التي فُعّلت عليها الإشعارات.`
  - "Take a break" → `خذ استراحة`
  - "Pause for 1 day" → `إيقاف ليوم واحد`
  - "Pause for 1 week" → `إيقاف لأسبوع`
  - "Start again on" → `تعود في`
  - "Pause until this date" → `إيقاف حتى هذا التاريخ`
  - "Paused. Reminders start again on" → `التذكيرات متوقفة مؤقتاً. تعود في`
  - "Start again now" → `استئناف الآن`
  - "Choose a date from tomorrow up to a year from now." → `اختر تاريخاً من الغد وحتى سنة من الآن.`
  - "Loading your reminders…" → `جار تحميل تذكيراتك…`
  - "Your reminders could not be loaded." → `تعذّر تحميل تذكيراتك.`
  - "Try again" → `إعادة المحاولة`
  - "Saved" → `تم الحفظ`
  - "That could not be saved. Please try again." → `تعذّر الحفظ. حاول مرة أخرى.`
  - "Would a friendly reminder help?" → `هل يفيدك تذكير لطيف؟`
  - "Choose reminders" → `اختيار التذكيرات`
  - "No thanks" → `لا، شكراً`
  - "All right. You can turn reminders on in Settings at any time." → `حسناً. يمكنك تفعيل التذكيرات من الإعدادات في أي وقت.`
  - "Meal" → `الوجبة`
  - "The times come from your plan. Choose others if you eat earlier or later." → `الأوقات مأخوذة من خطتك. اختر غيرها إن كنت تأكل أبكر أو لاحقاً.`
  - "At most 2 a day, and 3 more for meals. Never between 22:00 and 07:00, and none for what is already done. If a meal reminder and another one fall within 30 minutes, you get one." → `تذكيران في اليوم كحد أقصى، و3 تذكيرات أخرى للوجبات. لا شيء بين 22:00 و07:00، ولا تذكير بما أنجزته. وإذا حان تذكير وجبة وتذكير آخر خلال 30 دقيقة يصلك واحد فقط.`
  - "Meal reminders" → `تذكيرات الوجبات`
  - "Choose your times, or pause for Ramadan" → `اختر أوقاتك، أو أوقفها في رمضان`
  - "Ill or travelling? Pause your reminders. They start again by themselves." → `مريض أو مسافر؟ أوقف التذكيرات مؤقتاً، وستعود تلقائياً.`
  - "Pause for Ramadan" → `إيقاف التذكيرات في رمضان`
  - "All your reminders rest and start again by themselves." → `تتوقف كل تذكيراتك ثم تعود تلقائياً.`
  - "Expected dates:" → `التواريخ المتوقعة:`
  - "You can change them." → `يمكنك تغييرها.`
  - "Paused for Ramadan. Reminders start again on" → `التذكيرات متوقفة في رمضان. تعود في`
  - "Your reminders pause for Ramadan from" → `تتوقف تذكيراتك في رمضان من`
  - "They start again on" → `تعود في`
  - "Change the dates" → `تغيير التواريخ`
  - "Cancel this pause" → `إلغاء هذا الإيقاف`
  - "Save the dates" → `حفظ التواريخ`
  - "Check the two dates. There can be at most 40 days between them." → `راجع التاريخين. يمكن أن يكون بينهما 40 يوماً كحد أقصى.`
  - "You choose what and when. A few a day at most, never at night." → `أنت تختار ماذا ومتى. بضعة تذكيرات في اليوم كحد أقصى، ولا شيء ليلاً.`
- The Today card and the coach's fields for it (`AR` in `src/js/25-today.js`, migration 043). The streak is also a draft: "3-day streak" → `سلسلتك: 3 أيام متتالية`, with `يوم واحد`, `يومان متتاليان` and `يوماً متتالياً` for other numbers.
  - "Today" → `اليوم`
  - "Yesterday" → `أمس`
  - "Daily score" → `نتيجة اليوم`
  - "Which day" → `أي يوم`
  - "Ready when you are." → `ابدأ متى شئت.`
  - "A good start." → `بداية جيدة.`
  - "Nice work so far." → `عمل جميل حتى الآن.`
  - "A strong day." → `يوم قوي.`
  - "Everything done. Enjoy it." → `أنجزت كل شيء. استمتع بيومك.`
  - "Nothing planned today. Enjoy your day." → `لا شيء مخطط لليوم. استمتع بيومك.`
  - "Nothing was planned for this day." → `لم يكن هناك شيء مخطط لهذا اليوم.`
  - "Reach 80% to start a streak." → `صل إلى 80% لتبدأ سلسلة أيام.`
  - "You can still fill in yesterday until midnight." → `ما زال بإمكانك إكمال يوم أمس حتى منتصف الليل.`
  - "Busy Day" → `يوم مزدحم`
  - "Short on time? Use smaller targets." → `وقتك ضيق؟ استخدم أهدافاً أصغر.`
  - "Smaller targets. 80% keeps your streak." → `أهداف أصغر. تحافظ على سلسلتك عند 80%.`
  - "2 left this week." → `متبقٍ يومان هذا الأسبوع.`
  - "1 left this week." → `متبقٍ يوم واحد هذا الأسبوع.`
  - "Both Busy Days are used this week. New ones start on Monday." → `استخدمت يومي الازدحام هذا الأسبوع. تتجدد يوم الاثنين.`
  - "Supplements" → `المكملات`
  - "All taken" → `تم أخذ الكل`
  - "Morning" → `الصباح`
  - "Pre-workout" → `قبل التمرين`
  - "Post-workout" → `بعد التمرين`
  - "Evening" → `المساء`
  - "Supplement" → `مكمل`
  - "Meals" → `الوجبات`
  - "Meal" → `وجبة`
  - "Followed" → `التزمت`
  - "Swapped" → `استبدلت`
  - "Missed" → `لم أتناولها`
  - "Not logged" → `غير مسجلة`
  - "Menu" → `القائمة`
  - "Swapped counts fully." → `الاستبدال يُحتسب كاملاً.`
  - "Steps" → `الخطوات`
  - "Water" → `الماء`
  - "L" → `لتر`
  - "+1,000 steps" → `+1,000 خطوة`
  - "+500 ml" → `+500 مل`
  - "Type the number" → `اكتب الرقم`
  - "Total steps" → `إجمالي الخطوات`
  - "Total water · litres" → `إجمالي الماء · لتر`
  - "Save" → `حفظ`
  - "Cancel" → `إلغاء`
  - "Enter steps from 0 to 100,000." → `أدخل عدد خطوات من 0 إلى 100,000.`
  - "Enter water from 0 to 15 litres." → `أدخل كمية ماء من 0 إلى 15 لتراً.`
  - "Workout" → `التمرين`
  - "Done" → `تم`
  - "Optional on a Busy Day" → `اختياري في اليوم المزدحم`
  - "Undo" → `تراجع`
  - "Saving…" → `جارٍ الحفظ…`
  - "Saved" → `تم الحفظ`
  - "No connection. Your taps are kept on this device and saved when you are back online." → `لا يوجد اتصال. ضغطاتك محفوظة على هذا الجهاز وستُحفظ عند عودة الاتصال.`
  - "Loading your day…" → `جارٍ تحميل يومك…`
  - "Your day could not be loaded." → `تعذر تحميل يومك.`
  - "Try again" → `حاول مرة أخرى`
  - "You are viewing the client’s day. Only the client can log it." → `أنت تعرض يوم العميل. العميل وحده يمكنه تسجيله.`
  - "That day is closed now. You can log today and yesterday." → `أُغلق ذلك اليوم. يمكنك تسجيل اليوم وأمس.`
  - "Your plan has changed. The card now shows the new plan." → `تغيرت خطتك. تعرض البطاقة الآن الخطة الجديدة.`
  - "Something could not be saved. Please check your day." → `تعذر حفظ شيء ما. يرجى مراجعة يومك.`
  - "A new day has started." → `بدأ يوم جديد.`
  - "Your last taps are still being saved. Try again in a moment." → `ما زالت ضغطاتك الأخيرة قيد الحفظ. حاول مرة أخرى بعد لحظة.`
  - "Busy Day · steps" → `يوم مزدحم · الخطوات`
  - "Busy Day · water (litres)" → `يوم مزدحم · الماء (لتر)`
  - "Busy Day · meals to follow" → `يوم مزدحم · عدد الوجبات`
  - "Busy Day · workout" → `يوم مزدحم · التمرين`
  - "Optional that day" → `اختياري ذلك اليوم`
  - "Still counts" → `يبقى محتسباً`
  - "Busy Day has smaller targets and protects the streak. The client can use it twice a week. Leave a field empty to use about half of the normal target." → `لليوم المزدحم أهداف أصغر وهو يحمي سلسلة الأيام. يمكن للعميل استخدامه مرتين في الأسبوع. اترك الحقل فارغاً لاستخدام نحو نصف الهدف المعتاد.`
  - "When on the Today card" → `الوقت في بطاقة اليوم`
  - "Automatic, from the timing text" → `تلقائي من نص التوقيت`
  - "Only when needed · not in the score" → `عند الحاجة فقط · خارج النتيجة`
  - "All taken" → `أخذت الكل`
  - "Mark done" → `أنجزته`
  - "All followed" → `التزمت بالكل`
  - "Add" → `إضافة`
  - "h" → `س`
  - "min" → `د`
  - "Mark workout done" → `أنجزت التمرين`
  - "Use this menu today" → `استخدم هذه القائمة اليوم`
  - "meals logged today" → `وجبات مسجلة اليوم`
- Forgot password and recovery email (`src/js/24-account-ui.js`, migration 037):
  - "Forgot password?" → `هل نسيت كلمة المرور؟`
  - "Set a new password." → `عيّن كلمة مرور جديدة.`
  - "Choose a new password. This link works once, and you will be signed out on your other devices." → `اختر كلمة مرور جديدة. يعمل هذا الرابط مرة واحدة، وسيتم تسجيل خروجك من أجهزتك الأخرى.`
  - "Save new password" → `حفظ كلمة المرور الجديدة`
  - "Request a new link" → `اطلب رابطاً جديداً`
  - "Your password is saved." → `تم حفظ كلمة المرور.`
  - "This link is no longer valid. Request a new one from the sign-in page." → `لم يعد هذا الرابط صالحاً. اطلب رابطاً جديداً من صفحة تسجيل الدخول.`
  - "This link has expired. Request a new one from the sign-in page." → `انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من صفحة تسجيل الدخول.`
  - "This link has already been used. Sign in with your new password, or request a new link." → `تم استخدام هذا الرابط من قبل. سجّل الدخول بكلمة المرور الجديدة، أو اطلب رابطاً جديداً.`
  - "Your password is already being saved. Please try again in a minute." → `يجري حفظ كلمة المرور بالفعل. حاول مرة أخرى بعد دقيقة.`
  - "Use “Forgot password?” to get an email with your username and a link to set a new password. If no email arrives, ask your coach." → `استخدم «هل نسيت كلمة المرور؟» لتصلك رسالة فيها اسم المستخدم ورابط لتعيين كلمة مرور جديدة. إذا لم تصلك الرسالة، فاسأل مدربك.`
  - "Recovery email" → `البريد الإلكتروني للاسترداد`
  - "Links to reset a forgotten password go to this address. Only you can change it." → `تُرسل روابط إعادة تعيين كلمة المرور المنسية إلى هذا العنوان. أنت وحدك من يمكنه تغييره.`
  - "Save recovery email" → `حفظ بريد الاسترداد`
  - "From the website order. Clear the field and save to remove it." → `من طلب الموقع. امسح الحقل واحفظ لإزالته.`
  - "Set by you. Clear the field and save to remove it." → `أنت من حدّده. امسح الحقل واحفظ لإزالته.`
  - "Not saved yet. This is the contact email from the client’s profile: check it with the client, then save." → `لم يُحفظ بعد. هذا بريد التواصل من ملف العميل: تأكّد منه مع العميل ثم احفظ.`
  - "No recovery email. This client cannot reset a password by email." → `لا يوجد بريد استرداد. لا يمكن لهذا العميل إعادة تعيين كلمة المرور بالبريد.`
  - "The recovery email could not be loaded. Close this window and try again." → `تعذّر تحميل بريد الاسترداد. أغلق هذه النافذة وحاول مرة أخرى.`
  - "Recovery email saved." → `تم حفظ بريد الاسترداد.`
  - "Recovery email removed." → `تمت إزالة بريد الاسترداد.`
  - "Another client already uses this recovery email." → `يستخدم عميل آخر بريد الاسترداد هذا.`
  - "Enter a valid email address." → `أدخل بريداً إلكترونياً صالحاً.`
- Stay signed in and notifications (`src/js/24-account-ui.js`, migration 039):
  - "Stay signed in on this device" → `البقاء مسجّلاً للدخول على هذا الجهاز`
  - "Don’t use this on a shared device." → `لا تستخدم هذا الخيار على جهاز مشترك.`
  - "Lost a phone or used a shared device?" → `هل فقدت هاتفك أو استخدمت جهازاً مشتركاً؟`
  - "“Sign out” ends your sign-in and notifications on this device only. This ends them on every device, including this one." → `«تسجيل الخروج» ينهي دخولك وإشعاراتك على هذا الجهاز فقط. أما هذا الخيار فينهيهما على جميع الأجهزة، بما فيها هذا الجهاز.`
  - "Sign out of all devices" → `تسجيل الخروج من جميع الأجهزة`
  - "Sign out of all devices? Every device, including this one, must sign in again and turn notifications on again." → `هل تريد تسجيل الخروج من جميع الأجهزة؟ سيلزم تسجيل الدخول وتفعيل الإشعارات من جديد على كل جهاز، بما فيها هذا الجهاز.`
  - "You are signed out of all devices." → `تم تسجيل خروجك من جميع الأجهزة.`
  - "Your devices could not be signed out. Check your connection and try again." → `تعذّر تسجيل الخروج من أجهزتك. تحقّق من اتصالك وحاول مرة أخرى.`
  - "You will stay signed in on this device." → `ستبقى مسجّلاً للدخول على هذا الجهاز.`
  - "You will be signed out when you close this tab." → `سيتم تسجيل خروجك عند إغلاق علامة التبويب هذه.`
  - "This browser does not allow staying signed in." → `لا يسمح هذا المتصفح بالبقاء مسجّلاً للدخول.`
  - "You have been signed out. Please sign in again." → `تم تسجيل خروجك. يُرجى تسجيل الدخول مرة أخرى.`
  - "Notifications" → `الإشعارات`
  - "On iPhone and iPad, add the portal to your Home Screen first:" → `على iPhone وiPad، أضف البوابة إلى الشاشة الرئيسية أولاً:`
  - "Tap Share in your browser. It may be under the ••• menu." → `اضغط على «مشاركة» في المتصفح. قد تجدها ضمن قائمة •••.`
  - "Choose “Add to Home Screen”, then “Add”." → `اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة».`
  - "Open Panda from your Home Screen and sign in." → `افتح Panda من الشاشة الرئيسية وسجّل الدخول.`
  - "Come back to Settings and turn on notifications." → `عُد إلى الإعدادات وفعّل الإشعارات.`
  - "Notifications need iOS 16.4 or later. Update your iPhone or iPad, then try again." → `تتطلب الإشعارات نظام iOS 16.4 أو أحدث. حدّث جهاز iPhone أو iPad ثم حاول مرة أخرى.`
  - "This browser does not support notifications." → `لا يدعم هذا المتصفح الإشعارات.`
  - "Notifications are blocked for this site. Allow them in your browser or phone settings, then open this page again." → `الإشعارات محظورة لهذا الموقع. اسمح بها من إعدادات المتصفح أو الهاتف، ثم افتح هذه الصفحة مرة أخرى.`
  - "Get an alert on this device when something needs you. Alerts never show names, messages or health details." → `احصل على تنبيه على هذا الجهاز عندما يحتاج أمر إلى انتباهك. لا تعرض التنبيهات أسماء أو رسائل أو تفاصيل صحية.`
  - "Turn on notifications" → `تفعيل الإشعارات`
  - "Notifications are on for this device. Choose what you want to hear about." → `الإشعارات مفعّلة على هذا الجهاز. اختر ما تريد أن تصلك تنبيهات بشأنه.`
  - "New messages" → `الرسائل الجديدة`
  - "Client updates" → `تحديثات العملاء`
  - "Check-ins to review" → `متابعات بانتظار المراجعة`
  - "New intakes" → `استبيانات جديدة`
  - "Client access ending soon" → `وصول العملاء الذي ينتهي قريباً`
  - "Messages from your coach" → `رسائل من مدربك`
  - "Check-in reviewed" → `تمت مراجعة المتابعة`
  - "Plan published or updated" → `نشر خطة أو تحديثها`
  - "To open the right page straight from a notification, turn on “Stay signed in on this device” under Your account." → `لفتح الصفحة المناسبة مباشرة من الإشعار، فعّل «البقاء مسجّلاً للدخول على هذا الجهاز» ضمن حسابك.`
  - "Turn off on this device" → `إيقافها على هذا الجهاز`
  - "Notifications stay off until you allow them." → `تبقى الإشعارات متوقفة حتى تسمح بها.`
  - "Notifications could not be turned on. Try again." → `تعذّر تفعيل الإشعارات. حاول مرة أخرى.`
  - "Notifications are off on this device. Turn them on again." → `الإشعارات متوقفة على هذا الجهاز. فعّلها مرة أخرى.`
  - "This browser could not connect to its notification service. Try again later." → `تعذّر على المتصفح الاتصال بخدمة الإشعارات. حاول لاحقاً.`
  - "This browser cannot receive notifications from the portal." → `لا يمكن لهذا المتصفح استقبال إشعارات البوابة.`
- The notifications themselves (`supabase/functions/panda-push/handler.js`):
  - "You have a new message." → `لديك رسالة جديدة.`
  - "A check-in is ready for your review." → `هناك متابعة جاهزة لمراجعتك.`
  - "A new intake has been submitted." → `تم إرسال استبيان جديد.`
  - "A client update needs your attention." → `هناك تحديث من أحد العملاء يحتاج إلى انتباهك.`
  - "Client access is ending soon." → `صلاحية وصول أحد العملاء تنتهي قريباً.`
  - "Your check-in has been reviewed." → `تمت مراجعة متابعتك.`
  - "Your coach updated your plan." → `حدّث مدربك خطتك.`
  - "A small step from your plan is ready for you." → `خطوة صغيرة من خطتك بانتظارك.`
  - "Time for some fresh air? Your day has room for it." → `ما رأيك ببعض الهواء النقي؟ في يومك متسع لذلك.`
  - "Got a minute? Your Today card is ready for you." → `هل لديك دقيقة؟ بطاقة اليوم جاهزة لك.`
  - "It is your check-in day. Your coach looks forward to hearing from you." → `اليوم موعد متابعتك. مدربك يتطلع إلى سماع أخبارك.`
  - "Someone could use a friendly hello today." → `قد يسعد أحدهم بتحية لطيفة منك اليوم.`
  - "Hello from Panda. Your Today card is here whenever you are ready." → `تحية من باندا. بطاقة اليوم هنا متى أردت.`
  - "Time for your next meal. Your plan is ready." → `حان وقت وجبتك التالية. خطتك جاهزة.`
- The health log (`AR` in `src/js/25-health.js`). The consent statement is not in this list: the business owner approved it in both languages (section 4e):
  - "This is not medical advice, and your coach may not see it right away. In an emergency, call your local emergency number or get medical help now." → `هذه ليست نصيحة طبية، وقد لا يطّلع مدربك عليها فوراً. في حالات الطوارئ، اتصل برقم الطوارئ المحلي أو اطلب المساعدة الطبية الآن.`
  - "Health log" → `السجل الصحي`
  - "Injuries, illness, pain and limitations your coach should know about." → `الإصابات والأمراض والآلام والقيود التي ينبغي أن يعرفها مدربك.`
  - "Tell your coach about injuries, pain and illness." → `أخبر مدربك عن الإصابات والآلام والأمراض.`
  - "Current problems" → `المشكلات الحالية`
  - "Past problems" → `المشكلات السابقة`
  - "Report a problem" → `الإبلاغ عن مشكلة`
  - "Add a problem" → `إضافة مشكلة`
  - "Change this entry" → `تعديل هذا الإدخال`
  - "No current problems in the health log." → `لا توجد مشكلات حالية في السجل الصحي.`
  - "Report a problem when something changes." → `أبلغ عن المشكلة عندما يتغير شيء ما.`
  - "No past problems in the health log." → `لا توجد مشكلات سابقة في السجل الصحي.`
  - "Your intake questionnaire stays as you sent it. Changes since then belong here." → `يبقى استبيان البداية كما أرسلته. أضف هنا ما تغيّر منذ ذلك الحين.`
  - "The intake questionnaire is the original record. This log holds what changed since." → `استبيان البداية هو السجل الأصلي. يضم هذا السجل ما تغيّر منذ ذلك الحين.`
  - "Injury" → `إصابة`
  - "Illness" → `مرض`
  - "Pain" → `ألم`
  - "Limitation" → `قيد حركي`
  - "Head" → `الرأس`
  - "Neck" → `الرقبة`
  - "Shoulder" → `الكتف`
  - "Arm" → `الذراع`
  - "Elbow" → `المرفق`
  - "Wrist or hand" → `المعصم أو اليد`
  - "Chest" → `الصدر`
  - "Upper back" → `أعلى الظهر`
  - "Lower back" → `أسفل الظهر`
  - "Abdomen" → `البطن`
  - "Hip" → `الورك`
  - "Thigh" → `الفخذ`
  - "Knee" → `الركبة`
  - "Lower leg" → `أسفل الساق`
  - "Ankle or foot" → `الكاحل أو القدم`
  - "Whole body" → `الجسم كله`
  - "Other area" → `منطقة أخرى`
  - "Left" → `اليسار`
  - "Right" → `اليمين`
  - "Both sides" → `الجانبان`
  - "No side" → `بدون جانب محدد`
  - "No effect on training" → `لا يؤثر في التدريب`
  - "Some exercises are harder" → `بعض التمارين أصعب`
  - "Can’t do some exercises" → `لا يمكن أداء بعض التمارين`
  - "Can’t train" → `لا يمكن التدريب`
  - "What is it?" → `ما نوع المشكلة؟`
  - "Body area" → `منطقة الجسم`
  - "Side" → `الجانب`
  - "When did it start?" → `متى بدأت؟`
  - "Effect on training" → `التأثير في التدريب`
  - "Note · optional, up to 2,000 characters" → `ملاحظة · اختيارية، حتى 2,000 حرف`
  - "Choose…" → `اختر…`
  - "Send to your coach" → `إرسال إلى مدربك`
  - "Add to the health log" → `إضافة إلى السجل الصحي`
  - "Save changes" → `حفظ التغييرات`
  - "Reopen this entry" → `إعادة فتح هذا الإدخال`
  - "Cancel" → `إلغاء`
  - "The client sees this entry, marked “Added by coach”." → `يرى العميل هذا الإدخال مع عبارة «أضافه المدرب».`
  - "The same entry opens again. Describe how it is now." → `سيُفتح الإدخال نفسه مجدداً. صف الحالة كما هي الآن.`
  - "Update" → `تحديث`
  - "Mark as resolved" → `تحديد كمنتهية`
  - "It’s back" → `عادت المشكلة`
  - "Entered by mistake" → `أُدخلت بالخطأ`
  - "When was it resolved?" → `متى انتهت؟`
  - "Take this entry off the list? It stays in the history." → `هل تريد إزالة هذا الإدخال من القائمة؟ سيبقى في السجل السابق.`
  - "Since" → `منذ`
  - "Resolved on" → `انتهت في`
  - "Added by coach" → `أضافه المدرب`
  - "History" → `السجل السابق`
  - "Reported" → `تم الإبلاغ`
  - "Updated" → `تم التحديث`
  - "Marked as resolved" → `حُددت كمنتهية`
  - "You" → `أنت`
  - "Coach" → `المدرب`
  - "Client" → `العميل`
  - "Loading the health log…" → `جار تحميل السجل الصحي…`
  - "The health log could not be loaded. This does not mean it is empty." → `تعذّر تحميل السجل الصحي. لا يعني ذلك أنه فارغ.`
  - "Try again" → `حاول مرة أخرى`
  - "Your consent" → `موافقتك`
  - "DRAFT · for legal review" → `مسودة · قيد المراجعة القانونية`
  - "You are asked once. The wording, language and date are saved." → `نطلب ذلك مرة واحدة. يُحفظ النص واللغة والتاريخ.`
  - "Consent given on" → `مُنحت الموافقة في`
  - "Consent given in the intake questionnaire." → `مُنحت الموافقة في استبيان البداية.`
  - "You can’t add a problem yet. This client has not given consent in the intake questionnaire or the health log." → `لا يمكنك إضافة مشكلة بعد. لم يمنح هذا العميل موافقته في استبيان البداية ولا في السجل الصحي.`
  - "Saved to your health log." → `حُفظ في سجلك الصحي.`
  - "Saved to the client’s health log." → `حُفظ في السجل الصحي للعميل.`
  - "Anything changed with your health?" → `هل تغيّر شيء في صحتك؟`
  - "Injuries, illness, pain or a new limitation go in your health log. Your check-in is saved as a draft first." → `أضف الإصابات أو الأمراض أو الآلام أو القيود الجديدة إلى سجلك الصحي. تُحفظ متابعتك كمسودة أولاً.`
  - "Open the health log" → `فتح السجل الصحي`
  - "Back to your check-in" → `العودة إلى متابعتك`
  - "You are viewing the client’s page. Open the health log from Clients to add or mark an entry." → `أنت تعرض صفحة العميل. افتح السجل الصحي من صفحة العملاء لإضافة إدخال أو تعليمه.`
  - "The health log is switched off." → `السجل الصحي متوقف حالياً.`
  - "New report" → `بلاغ جديد`
  - "Got worse" → `ازدادت سوءاً`
  - "Is back" → `عادت`
  - "Mark as seen" → `تحديد كمقروء`
  - "Marked as seen." → `تم التحديد كمقروء.`
  - "Seen on" → `اطّلعت عليه في`
  - "Private note · only you can see it" → `ملاحظة خاصة · لا يراها غيرك`
  - "Save private note" → `حفظ الملاحظة الخاصة`
  - "Private note saved." → `حُفظت الملاحظة الخاصة.`
  - "New health report" → `بلاغ صحي جديد`
  - "Health problem got worse" → `ازدادت مشكلة صحية سوءاً`
  - "Health problem is back" → `عادت مشكلة صحية`
  - "Reports may be waiting. Try again." → `قد تكون هناك بلاغات بانتظارك. حاول مرة أخرى.`
  - "Health log could not be loaded" → `تعذّر تحميل السجل الصحي`
  - "Checking the health log…" → `جار التحقق من السجل الصحي…`
  - "Current health problems" → `مشكلات صحية حالية`
  - "These clients use this plan. Check it against their health log. You can still save." → `يستخدم هؤلاء العملاء هذه الخطة. راجعها وفق سجلهم الصحي. لا يزال بإمكانك الحفظ.`
  - "Check the plan against the health log. You can still save." → `راجع الخطة وفق السجل الصحي. لا يزال بإمكانك الحفظ.`
  - "The health log could not be loaded. The clients on this plan may have health problems. You can still save." → `تعذّر تحميل السجل الصحي. قد تكون لدى عملاء هذه الخطة مشكلات صحية. لا يزال بإمكانك الحفظ.`
  - "The health log could not be loaded. This client may have health problems. You can still save." → `تعذّر تحميل السجل الصحي. قد تكون لدى هذا العميل مشكلات صحية. لا يزال بإمكانك الحفظ.`
  - "The health log could not be loaded. This client may have health problems." → `تعذّر تحميل السجل الصحي. قد تكون لدى هذا العميل مشكلات صحية.`
  - "This client has current health problems. Check the plan against the health log." → `لدى هذا العميل مشكلات صحية حالية. راجع الخطة وفق السجل الصحي.`
  - "Account unavailable. Sign in again." → `الحساب غير متاح. سجّل الدخول مرة أخرى.`
  - "This entry is not available." → `هذا الإدخال غير متاح.`
  - "This health log is not available." → `هذا السجل الصحي غير متاح.`
  - "Only the client can change an entry they added." → `لا يمكن تعديل الإدخال إلا من العميل الذي أضافه.`
  - "Only the coach can do this." → `هذا الإجراء متاح للمدرب فقط.`
  - "This entry was changed in the meantime. Nothing was saved. Reopen it and try again." → `تم تغيير هذا الإدخال في هذه الأثناء. لم يُحفظ شيء. أعد فتحه وحاول مرة أخرى.`
  - "This is no longer possible for this entry." → `لم يعد ذلك ممكناً لهذا الإدخال.`
  - "Choose a date between the start date and today." → `اختر تاريخاً بين تاريخ البداية واليوم.`
  - "This entry could not be added. Try again." → `تعذّرت إضافة هذا الإدخال. حاول مرة أخرى.`
  - "This health log is full. Contact your coach." → `هذا السجل الصحي ممتلئ. تواصل مع مدربك.`
  - "Read and tick the consent statement first." → `اقرأ نص الموافقة وحدد المربع أولاً.`
  - "The consent statement has changed. Reload the page, read it and tick it again." → `تغيّر نص الموافقة. أعد تحميل الصفحة واقرأه وحدد المربع مرة أخرى.`
  - "This entry is not complete." → `هذا الإدخال غير مكتمل.`
  - "Choose one of the listed answers." → `اختر إحدى الإجابات المدرجة.`
  - "The note can have up to 2,000 characters." → `يمكن أن تصل الملاحظة إلى 2,000 حرف.`
  - "Choose a valid start date." → `اختر تاريخ بداية صحيحاً.`
  - "The start date cannot be in the future." → `لا يمكن أن يكون تاريخ البداية في المستقبل.`
- The client's tabs, profile menu, first week and the pages behind the tabs (`AR` in `src/js/25-tabs.js`):
  - "Train" → `التمرين`
  - "Eat" → `الطعام`
  - "Your cardio plan" → `خطة الكارديو الخاصة بك`
  - "Exercise guides" → `شرح التمارين`
  - "How to do each exercise" → `طريقة أداء كل تمرين`
  - "Picked by your coach" → `اختارها لك مدربك`
  - "What to take and when" → `ماذا تتناول ومتى`
  - "Daily records" → `السجلات اليومية`
  - "Steps, water, sleep and habits" → `الخطوات والماء والنوم والعادات`
  - "Tell your coach how the week went" → `أخبر مدربك كيف كان أسبوعك`
  - "Pain, injury or illness" → `ألم أو إصابة أو مرض`
  - "Guides" → `الأدلة`
  - "Short reads for your plan" → `قراءات قصيرة تدعم خطتك`
  - "Profile and settings" → `الملف الشخصي والإعدادات`
  - "My profile" → `ملفي الشخصي`
  - "Your details and your package" → `بياناتك وباقتك`
  - "Complete your setup" → `أكمل إعدادك`
  - "A few quick confirmations" → `بعض التأكيدات السريعة`
  - "The phases of your coaching" → `مراحل تدريبك`
  - "Contact details" → `بيانات التواصل`
  - "How to reach your coach" → `كيف تتواصل مع مدربك`
  - "Settings" → `الإعدادات`
  - "Reminders, notifications and account" → `التذكيرات والإشعارات والحساب`
  - "Language" → `اللغة`
  - "Account" → `الحساب`
  - "Pages" → `الصفحات`
  - "The menu is simpler now" → `أصبحت القائمة أبسط`
  - "Nothing is gone. This is where things are:" → `لم يُحذف شيء. إليك أماكن الصفحات:`
  - "Got it" → `فهمت`
  - "Everything else" → `كل ما عدا ذلك`
  - "Behind your picture at the top" → `خلف صورتك في الأعلى`
  - "Hi" → `مرحباً`
  - "Start workout" → `ابدأ التمرين`
  - "See today’s meals" → `اعرض وجبات اليوم`
  - "See your next workout" → `اعرض تمرينك القادم`
  - "Do your weekly check-in" → `أكمل متابعتك الأسبوعية`
  - "Finish your check-in" → `أنهِ متابعتك`
  - "Due now" → `حان موعدها`
  - "Message your coach" → `راسل مدربك`
  - "Sleep, cardio and notes" → `النوم والكارديو والملاحظات`
  - "Sleep · hours" → `النوم · ساعات`
  - "Cardio · minutes" → `الكارديو · دقائق`
  - "Notes" → `ملاحظات`
  - "Fill in at least one." → `املأ خانة واحدة على الأقل.`
  - "The day changed. Open it again." → `تغيّر اليوم. افتحه من جديد.`
  - "Enter sleep from 0 to 24 hours." → `أدخل ساعات نوم من 0 إلى 24.`
  - "Enter cardio from 0 to 1,440 minutes." → `أدخل دقائق كارديو من 0 إلى 1,440.`
  - "Your sessions" → `جلساتك`
  - "No workout today." → `لا تمرين اليوم.`
  - "Today’s workout is done." → `أنجزت تمرين اليوم.`
  - "Grocery list" → `قائمة التسوق`
  - "Next meal" → `الوجبة التالية`
  - "Add weight" → `أضف الوزن`
  - "Change today’s weight" → `عدّل وزن اليوم`
  - "Last" → `الأخير`
  - "One number is enough" → `رقم واحد يكفي`
  - "Today’s weight · kg" → `وزن اليوم · كغ`
  - "Another date or measurement" → `تاريخ أو قياس آخر`
  - "Enter a weight from 20 to 400 kg." → `أدخل وزناً من 20 إلى 400 كغ.`
  - "Add photo" → `أضف صورة`
  - "Older photos" → `صور أقدم`
  - "Take a photo every few weeks to see the change." → `التقط صورة كل بضعة أسابيع لترى التغيّر.`
  - "Older records" → `سجلات أقدم`
  - "Steps, cardio, water, sleep and habits" → `الخطوات والكارديو والماء والنوم والعادات`
  - "Add today’s record" → `أضف سجل اليوم`
  - "Change today’s record" → `عدّل سجل اليوم`
  - "You can also choose an older day" → `يمكنك أيضاً اختيار يوم سابق`
  - "Your targets" → `أهدافك`
  - "Your days" → `أيامك`
  - "Cardio guide" → `دليل الكارديو`
  - "Follow the cardio agreed with your coach." → `اتبع الكارديو المتفق عليه مع مدربك.`
  - "Due" → `مستحقة`
  - "Your first week" → `أسبوعك الأول`
  - "Answer a few questions so your coach can plan for you." → `أجب عن بعض الأسئلة ليتمكن مدربك من إعداد خطتك.`
  - "Look at your plan and confirm three things." → `اطّلع على خطتك وأكّد ثلاثة أمور.`
  - "Tap what you did today in the list below." → `اضغط على ما أنجزته اليوم في القائمة أدناه.`
  - "One number shows your coach where you start." → `رقم واحد يوضح لمدربك نقطة بدايتك.`
  - "You will be glad to compare it later. Only you and your coach see it." → `ستسعد بالمقارنة لاحقاً. لا يراها إلا أنت ومدربك.`
  - "Start the questions" → `ابدأ الأسئلة`
  - "Check your plan" → `اطّلع على خطتك`
  - "Add your first weight" → `أضف وزنك الأول`
  - "Add your first photo" → `أضف صورتك الأولى`
  - "Not now" → `ليس الآن`
  - "Your plan" → `خطتك`
  - "Open each one, then tick it." → `افتح كل بند ثم ضع علامة عليه.`
  - "All done. Go to Today" → `اكتمل كل شيء. انتقل إلى اليوم`
  - "Your coach is preparing your plan." → `مدربك يعدّ خطتك.`
  - "You will see the plan here as soon as it is ready" → `ستظهر خطتك هنا فور جاهزيتها`
- The intake's answers next to the profile (`AR` in `src/js/25-intake.js`):
  - "Fill in what is empty and correct what has changed." → `املأ الخانات الفارغة وصحّح ما تغيّر.`
  - "Your values stay until you choose." → `تبقى قيمك كما هي حتى تختار.`
  - "On the profile" → `في الملف`
  - "In the intake" → `في الاستبيان`
  - "Keep mine" → `إبقاء قيمتي`
  - "Use the intake" → `استخدام الاستبيان`
  - "Profile updated from the intake." → `تم تحديث الملف من الاستبيان.`
  - "Your value stays." → `بقيت قيمتك.`
  - "What the client answered. The profile may differ: see Profile below." → `ما أجاب به العميل. قد يختلف الملف: انظر الملف أدناه.`
  - "Gender" → `الجنس`
  - "Details are missing for this plan" → `تفاصيل ناقصة لهذه الخطة`
  - "You can still save. Check these before the client follows the plan." → `لا يزال بإمكانك الحفظ. تحقق من هذه قبل أن يتبع العميل الخطة.`
  - "Missing" → `ناقص`
  - "Male" → `ذكر`
  - "Female" → `أنثى`
- The exercise form, when a field is missing (`src/js/26-portal.js`): "Not saved. Missing: " → `لم يتم الحفظ. الناقص: `, "Exercise name" → `اسم التمرين`, "Muscle groups" → `مجموعات العضلات`, "Equipment" → `المعدات`, "Instructions" → `التعليمات`, "Fill this in" → `املأ هذا الحقل`.
- The note under the calorie calculator (`src/js/26-portal.js`): only the order of the words changed, "calories, protein, carbs and fat" → `السعرات والبروتين والكربوهيدرات والدهون`.
- The plan editor and the answers of an older check-in (`rt(…)` in `src/js/26-portal.js`):
  - "Day variant" → `قائمة يوم`
  - "Training day" → `يوم تدريب`
  - "Fiber" → `الألياف`
  - "h · quality" → `ساعة · الجودة`
- The coach's tabs, lists, client list and short forms (`AR` in `src/js/25-coach.js`):
  - "Overview" → `نظرة عامة`
  - "Plans" → `الخطط`
  - "Library" → `المكتبة`
  - "Create plan" → `إنشاء خطة`
  - "What kind of plan?" → `ما نوع الخطة؟`
  - "Training plan" → `خطة تدريب`
  - "Cardio plan" → `خطة كارديو`
  - "Nutrition plan" → `خطة تغذية`
  - "Supplement template" → `قالب مكملات`
  - "Client plans and templates" → `خطط العملاء والقوالب`
  - "Calorie calculator" → `حاسبة السعرات`
  - "Calories and macros for a client" → `السعرات والمغذيات لعميل`
  - "Drafts" → `مسودات`
  - "Exercises" → `التمارين`
  - "Cardio exercises" → `تمارين الكارديو`
  - "Foods" → `الأطعمة`
  - "Guides and content" → `الأدلة والمحتوى`
  - "Articles" → `المقالات`
  - "Need a fiber value" → `تحتاج قيمة الألياف`
  - "Supplement references" → `مراجع المكملات`
  - "What each supplement is for" → `الغرض من كل مكمل`
  - "Coach account" → `حساب المدرب`
  - "Packages" → `الباقات`
  - "What each package includes" → `ما تشمله كل باقة`
  - "Create, edit and print" → `إنشاء وتعديل وطباعة`
  - "What your clients see" → `ما يراه عملاؤك`
  - "Account, notifications and data" → `الحساب والإشعارات والبيانات`
  - "Add a client" → `إضافة عميل`
  - "Full name" → `الاسم الكامل`
  - "Username for signing in" → `اسم المستخدم لتسجيل الدخول`
  - "Letters and numbers, no spaces." → `حروف إنجليزية وأرقام بلا مسافات.`
  - "1 month" → `شهر واحد`
  - "3 months" → `3 أشهر`
  - "6 months" → `6 أشهر`
  - "12 months" → `12 شهراً`
  - "The length of the package, from today. Empty means no end." → `مدة الباقة بدءاً من اليوم. اتركه فارغاً لعدم وجود نهاية.`
  - "Email · optional" → `البريد الإلكتروني · اختياري`
  - "If they forget the password, the link for a new one goes to this address." → `إذا نسي العميل كلمة المرور، يُرسل رابط كلمة المرور الجديدة إلى هذا العنوان.`
  - "WhatsApp number · optional" → `رقم واتساب · اختياري`
  - "With the country code. It gives you a WhatsApp button for this client." → `مع رمز الدولة. يظهر لك زر واتساب لهذا العميل.`
  - "The client answers the rest in the intake: age, height, weight, goal and health. Plans and targets are on the client page." → `يجيب العميل عن الباقي في الاستبيان: العمر والطول والوزن والهدف والصحة. الخطط والأهداف في صفحة العميل.`
  - "Add client" → `إضافة العميل`
  - "The client was added, but the email for password links was not saved. Set it on the client page under More." → `تمت إضافة العميل، لكن لم يُحفظ بريد روابط كلمة المرور. أضفه في صفحة العميل ضمن المزيد.`
  - "Choose the date on which access ends." → `اختر تاريخ انتهاء الوصول.`
  - "Changes are saved when you select Save plan." → `تُحفظ التغييرات عند اختيار «حفظ الخطة».`
  - "Build a training programme" → `إنشاء برنامج تدريبي`
  - "Build a nutrition strategy" → `إنشاء خطة تغذية`
  - "Back to plans" → `العودة إلى الخطط`
  - "Plan name" → `اسم الخطة`
  - "Coach guidance / notes" → `إرشادات المدرب / ملاحظات`
  - "Session name" → `اسم الجلسة`
  - "Weekday" → `يوم الأسبوع`
  - "Load guidance" → `إرشادات الوزن`
  - "Coach cue" → `توجيه المدرب`
  - "Effort scale" → `مقياس الجهد`
  - "Effort target" → `مستوى الجهد المطلوب`
  - "RIR · reps in reserve" → `RIR · تكرارات متبقية`
  - "What do RIR / RPE mean?" → `ما معنى RIR / RPE؟`
  - "Add training day" → `إضافة يوم تدريب`
  - "Remove day" → `إزالة اليوم`
  - "Move day up" → `نقل اليوم إلى أعلى`
  - "Move day down" → `نقل اليوم إلى أسفل`
  - "Coach targets" → `أهداف المدرب`
  - "Variant name" → `اسم القائمة`
  - "Meal name" → `اسم الوجبة`
  - "Preparation / guidance" → `التحضير / الإرشادات`
  - "Add day variant" → `إضافة قائمة يوم`
  - "Remove variant" → `إزالة القائمة`
  - "Wins" → `الإنجازات`
  - "Challenges" → `التحديات`
  - "Questions" → `الأسئلة`
  - "No note" → `لا توجد ملاحظة`
  - "Feedback visible to the client" → `ملاحظات يراها العميل`
  - "Internal coach note" → `ملاحظة داخلية للمدرب`
  - "View / update" → `عرض / تعديل`
  - "Timezone" → `المنطقة الزمنية`
  - "default" → `افتراضية`
  - "Pause or reactivate access using the client’s status in Manage profile. Set, extend or renew the access expiry date there as well. Issue a new start password if the client cannot sign in." → `أوقف الوصول مؤقتاً أو أعد تفعيله من حالة العميل في «إدارة الملف». ومن هناك أيضاً حدّد تاريخ انتهاء الوصول أو مدّده أو جدّده. أصدر كلمة مرور بداية جديدة إذا تعذّر على العميل تسجيل الدخول.`
  - "Delete client and all data" → `حذف العميل وكل بياناته`
  - "Permanently deletes" → `يحذف نهائياً`
  - "their sign-in, profile, intake, check-ins, measurements, progress photos, messages and history. This cannot be undone." → `تسجيل الدخول والملف الشخصي والاستبيان والمتابعات والقياسات وصور التقدم والرسائل والسجل. لا يمكن التراجع عن ذلك.`
  - "their sign-in, profile, intake, health log, check-ins, measurements, progress photos, messages and history. This cannot be undone." → `تسجيل الدخول والملف الشخصي والاستبيان والسجل الصحي والمتابعات والقياسات وصور التقدم والرسائل والسجل. لا يمكن التراجع عن ذلك.`
  - "Invoices are kept, read-only, with the client’s name and email. Website orders are not affected. The deletion is recorded in your activity log." → `تُحفظ الفواتير للقراءة فقط مع اسم العميل وبريده الإلكتروني. لا تتأثر طلبات الموقع. يُسجَّل الحذف في سجل نشاطك.`
  - "Type {name} to confirm" → `اكتب {name} للتأكيد`
  - "Checkins" → `المتابعات`
  - "Flexible" → `مرن`
  - "Save a draft or publish a version. Clients see their assigned published plan." → `احفظ مسودة أو انشر نسخة. يرى العملاء الخطة المنشورة المخصصة لهم.`
  - "Programme duration" → `مدة البرنامج`
  - "seconds" → `ثوانٍ`
  - "Reference" → `المرجع`
  - "Access has ended." → `انتهى الوصول.`
  - "Last day of access today." → `اليوم هو آخر يوم وصول.`
- Plans: new, copied and shared (`AR` in `src/js/25-plans.js`):
  - "A clean copy. Names of clients, the description and all notes were left out. Write your own, or leave them empty." → `نسخة نظيفة. لم تُنسخ أسماء العملاء ولا الوصف ولا الملاحظات. اكتب نصك أو اتركها فارغة.`
  - "Enter the calorie target before you publish this plan." → `أدخل هدف السعرات قبل نشر هذه الخطة.`
  - "Needs a plan" → `يحتاج إلى خطة`
  - "since today" → `منذ اليوم`
  - "waiting 1 day" → `ينتظر منذ يوم واحد`
  - "waiting {n} days" → `أيام الانتظار: {n}`
  - "No training plan" → `بدون خطة تدريب`
  - "No nutrition plan" → `بدون خطة تغذية`
  - "This client has no nutrition plan yet. Assign one first." → `ليس لهذا العميل خطة تغذية بعد. خصص له خطة أولاً.`
  - "No client has a nutrition plan yet. Assign one first." → `لا يوجد عميل لديه خطة تغذية بعد. خصص خطة أولاً.`
  - "Your coach has not assigned this plan yet." → `لم يخصص مدربك هذه الخطة بعد.`
  - "This plan is used by" → `هذه الخطة يستخدمها`
  - "Your changes apply to all of them when you save." → `تنطبق تغييراتك عليهم جميعاً عند الحفظ.`
  - "Your changes apply to this client when you save." → `تنطبق تغييراتك على هذا العميل عند الحفظ.`
  - "Make a copy for this client" → `إنشاء نسخة لهذا العميل`
  - "The copy keeps the changes you made here. It is assigned to this client at once, and the others keep the plan as it was saved." → `تحتفظ النسخة بالتغييرات التي أجريتها هنا. تُخصص لهذا العميل فوراً، ويحتفظ الآخرون بالخطة كما حُفظت.`
  - "The copy is assigned. You are now editing the plan of" → `تم تخصيص النسخة. أنت الآن تعدّل خطة`
  - "Clients with a standard plan" → `عملاء لديهم خطة قياسية`
  - "They still have the plan that every new client used to get by itself. New clients start without one." → `ما زالت لديهم الخطة التي كان كل عميل جديد يحصل عليها تلقائياً. يبدأ العملاء الجدد الآن بدون خطة.`
  - "Copies from recipes" → `نسخ من الوصفات`
  - "Adding a recipe to a meal plan used to make a new food for every ingredient. It no longer does. Nothing was deleted: plans still use some of these." → `كانت إضافة وصفة إلى خطة وجبات تنشئ طعاماً جديداً لكل مكوّن. لم يعد ذلك يحدث. لم يُحذف شيء: ما زالت بعض الخطط تستخدمها.`
  - "copies" → `عدد النسخ`
  - "used in plans" → `خطط تستخدمها`

- Plans from the client's page (`AR` in `src/js/25-client-plans.js`):
  - "Training" → `التدريب`
  - "Cardio" → `الكارديو`
  - "Nutrition" → `التغذية`
  - "Supplements" → `المكملات`
  - "For" → `لـ`
  - "Template" → `قالب`
  - "Templates" → `القوالب`
  - "Client plans" → `خطط العملاء`
  - "Drafts" → `المسودات`
  - "All" → `الكل`
  - "Draft" → `مسودة`
  - "Show" → `عرض`
  - "Search by plan or client" → `ابحث باسم الخطة أو العميل`
  - "No plans match." → `لا توجد خطط مطابقة.`
  - "Choose a plan" → `اختيار خطة`
  - "Copy and change" → `نسخ وتعديل`
  - "Create new plan" → `إنشاء خطة جديدة`
  - "Assign" → `تخصيص`
  - "Current" → `الحالية`
  - "None" → `لا يوجد`
  - "Edit plan" → `تعديل الخطة`
  - "Continue" → `متابعة`
  - "Package" → `الباقة`
  - "Not in package" → `غير مشمول بالباقة`
  - "Choose a training plan" → `اختيار خطة تدريب`
  - "Choose a cardio plan" → `اختيار خطة كارديو`
  - "Choose a nutrition plan" → `اختيار خطة تغذية`
  - "Choose a supplement plan" → `اختيار خطة مكملات`
  - "Copy a training plan" → `نسخ خطة تدريب`
  - "Copy a cardio plan" → `نسخ خطة كارديو`
  - "Copy a nutrition plan" → `نسخ خطة تغذية`
  - "Copy a supplement plan" → `نسخ خطة مكملات`
  - "No published plan yet. Create one, or copy one and change it." → `لا توجد خطة منشورة بعد. أنشئ خطة أو انسخ خطة وعدّلها.`
  - "No plan to copy yet." → `لا توجد خطة لنسخها بعد.`
  - "Plans of other clients" → `خطط عملاء آخرين`
  - "They cannot be assigned. A clean copy leaves out names, notes and numbers." → `لا يمكن تخصيصها. النسخة النظيفة تستبعد الأسماء والملاحظات والأرقام.`
  - "Make a clean copy" → `إنشاء نسخة نظيفة`
  - "A supplement plan replaces the supplements this client has now." → `تستبدل خطة المكملات المكملات الحالية لهذا العميل.`
  - "Only {name} uses this plan." → `{name} فقط يستخدم هذه الخطة.`
  - "Mark as client plan" → `تحديد كخطة عميل`
  - "Marked as a client plan. It is deleted together with the client." → `تم التحديد كخطة عميل. تُحذف مع العميل.`
  - "Plan for" → `خطة لـ`
  - "Intake not finished" → `لم يكتمل الاستبيان`
  - "Goal weight" → `الوزن المستهدف`
  - "Not set" → `غير محدد`
  - "Goal" → `الهدف`
  - "Age" → `العمر`
  - "Height" → `الطول`
  - "Weight" → `الوزن`
  - "Training time" → `وقت التدريب`
  - "days" → `أيام`
  - "min" → `دقيقة`
  - "Focus" → `التركيز`
  - "Equipment" → `المعدات`
  - "Health answers" → `الإجابات الصحية`
  - "None reported" → `لم يُذكر شيء`
  - "Allergies" → `الحساسية`
  - "Food preferences" → `تفضيلات الطعام`
  - "Limitations" → `القيود`
  - "Everything from the intake" → `كل ما ورد في الاستبيان`
  - "Save as draft" → `حفظ كمسودة`
  - "Save and assign" → `حفظ وتخصيص`
  - "Save plan" → `حفظ الخطة`
  - "Also save as a template" → `حفظ كقالب أيضاً`
  - "Saved as a template under Plans, as a draft and without the client’s name, notes and numbers." → `حُفظت كقالب ضمن الخطط، كمسودة ومن دون اسم العميل وملاحظاته وأرقامه.`
  - "Back to client" → `العودة إلى العميل`
  - "Draft saved. The client does not see it." → `حُفظت المسودة. لا يراها العميل.`
  - "Plan saved." → `حُفظت الخطة.`
  - "This kind of plan is not in the package of this client. You can save a draft." → `هذا النوع من الخطط غير مشمول بباقة هذا العميل. يمكنك حفظ مسودة.`
  - "The client sees this plan. Your changes are visible when you save." → `يرى العميل هذه الخطة. تظهر تغييراتك عند الحفظ.`
  - "The client sees this plan after “Save and assign”." → `يرى العميل هذه الخطة بعد «حفظ وتخصيص».`
  - "Plan assigned. The client is active now:" → `تم تخصيص الخطة. العميل نشط الآن:`
  - "Plan assigned. The client becomes active when the intake is in and you choose “Make active”:" → `تم تخصيص الخطة. يصبح العميل نشطاً عند وصول الاستبيان واختيارك «تفعيل العميل»:`
  - "Plan assigned:" → `تم تخصيص الخطة:`
  - "This plan belongs to another client. Make a clean copy instead." → `هذه الخطة تخص عميلاً آخر. أنشئ نسخة نظيفة بدلاً من ذلك.`
  - "Other clients use this plan. Make a clean copy instead." → `يستخدم عملاء آخرون هذه الخطة. أنشئ نسخة نظيفة بدلاً من ذلك.`
  - "Unsaved plan changes on this device" → `تغييرات خطط غير محفوظة على هذا الجهاز`
  - "They were kept when the page was closed or the connection was lost." → `حُفظت هنا عندما أُغلقت الصفحة أو انقطع الاتصال.`
  - "Discard" → `تجاهل`
  - "Discard these unsaved changes?" → `هل تريد تجاهل هذه التغييرات غير المحفوظة؟`
  - "Your unsaved changes are back. Save the plan to keep them." → `عادت تغييراتك غير المحفوظة. احفظ الخطة للاحتفاظ بها.`
  - "Discard my changes" → `تجاهل تغييراتي`
  - "Signing out removes the unsaved plan changes on this device. Sign out?" → `يؤدي تسجيل الخروج إلى إزالة تغييرات الخطط غير المحفوظة على هذا الجهاز. هل تريد الخروج؟`
  - "This plan was changed on another device. Nothing was overwritten, and your changes are still here." → `تم تغيير هذه الخطة على جهاز آخر. لم يُستبدل شيء، وتغييراتك ما زالت هنا.`
  - "Keep mine as a separate draft" → `الاحتفاظ بنسختي كمسودة منفصلة`
  - "Open the newer plan" → `فتح الخطة الأحدث`
  - "Your changes are now a separate draft. The newer plan is unchanged." → `أصبحت تغييراتك مسودة منفصلة. لم تتغير الخطة الأحدث.`
  - "Something else was changed on another device. It is loaded now. Save again." → `تم تغيير شيء آخر على جهاز آخر. تم تحميله الآن. احفظ مرة أخرى.`
  - "Delete plan" → `حذف الخطة`
  - "Delete this plan?" → `هل تريد حذف هذه الخطة؟`
  - "Nobody uses this plan." → `لا أحد يستخدم هذه الخطة.`
  - "This plan is used by" → `هذه الخطة يستخدمها`
  - "They have no plan of this kind until you assign another one." → `لن تكون لديهم خطة من هذا النوع حتى تخصص خطة أخرى.`
  - "They keep the supplements they have now." → `يحتفظون بالمكملات الحالية.`
  - "Its earlier versions are deleted too. This cannot be undone." → `تُحذف إصداراتها السابقة أيضاً. لا يمكن التراجع عن ذلك.`
  - "Plan deleted." → `تم حذف الخطة.`
  - "Cancel" → `إلغاء`
  - "Plans made for this client are deleted too:" → `تُحذف أيضاً الخطط المخصصة لهذا العميل:`
  - "These plans look personal but are not marked as a client plan. They stay:" → `تبدو هذه الخطط شخصية لكنها غير محددة كخطة عميل. ستبقى:`
  - "Your coach still needs a few answers from you." → `ما زال مدربك يحتاج إلى بعض إجاباتك.`
  - "Finish the questions" → `أكمل الأسئلة`
  - "Nutrition targets" → `أهداف التغذية`
  - "Supplement plan" → `خطة المكملات`
  - "Draft opened. Check it, then choose “Save and assign”." → `فُتحت المسودة. راجعها ثم اختر «حفظ وتخصيص».`
- Assigning the first plan, and the goal weight in the intake (`AR` in `src/js/25-overview.js`, `25-client.js` and `25-intake.js`):
  - "Health answer: check the plan" → `إجابة صحية: راجع الخطة`
  - "Needs a nutrition plan" → `يحتاج إلى خطة تغذية`
  - "Read these before you continue" → `اقرأ هذه قبل المتابعة`
  - "Health answers in the intake" → `الإجابات الصحية في الاستبيان`
  - "All answers of the intake" → `كل إجابات الاستبيان`
  - "I have read these answers." → `قرأت هذه الإجابات.`
  - "Assign and make active" → `تخصيص وتفعيل العميل`
  - "The client already has a plan. Check it against these answers." → `لدى العميل خطة بالفعل. راجعها وفق هذه الإجابات.`
  - "Goal weight · kg (optional)" → `الوزن المستهدف · كغ (اختياري)`
  - "Enter a goal weight of 20–400 kg, or leave it empty." → `أدخل وزناً مستهدفاً بين 20 و400 كغ أو اتركه فارغاً.`
  - "Goal weight at intake" → `الوزن المستهدف عند الاستبيان`
  - "Goal weight · current profile" → `الوزن المستهدف · الملف الحالي`
  - "The client already has a plan. Check it against the answers." → `لدى العميل خطة بالفعل. راجعها وفق الإجابات.`
  - "Goal weight · kg (optional)" in the client form (`src/js/26-portal.js`) is the same text.

**Updating to the coach intake rule (migration 025).** Apply it with `supabase db push` after migrations 023 and 024; it stops with "review migration 025" and changes nothing if either is missing. From then on a coach account can only change an intake's status: reopen it, or open an empty one for a client who has none. Saves that would change a client's answers, submission date, profile snapshot or health flag are refused with a message naming what cannot change. Deploy the app version from the same release at the same time: its backup restore leaves intakes untouched. With an older app version, restoring a backup whose intakes differ from the current ones is refused as a whole. Migration 025 changes the intake trigger installed by 023. If 023 is ever re-run, re-run 025 afterwards. Safe to re-run; it adds no table lock.

Supabase holds accounts, records, plan/event history and custom content in the database, and uploaded images in two private Storage buckets (migration 033). Supabase's database backups contain only the records that point to those files, not the files themselves (the file bytes are not in the database), so the buckets need their own backup: `npm run media:backup:prod` (section 7) copies them to R2. Cloudflare holds the shipped static media. Arrange database and Auth backups in your own account and test restoration. Supabase deployment settings, billing, domain/DNS and backup policies are account operations and are not automatically recreated by this ZIP.

Official references checked when preparing this guide (2026-10-02):

- [Cloudflare Pages commands](https://developers.cloudflare.com/workers/wrangler/commands/pages/)
- [Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Supabase CLI](https://supabase.com/docs/reference/cli/introduction)
- [Deploy Edge Functions](https://supabase.com/docs/guides/functions/deploy)
- [Function configuration](https://supabase.com/docs/guides/functions/function-configuration)
- [Password Auth](https://supabase.com/docs/guides/auth/passwords)
