# Train With Panda: continue from here

Status on 31 December 2026. This file contains no secrets. Keep it that way.

**How to use it:** give this file to a new Claude chat, or save it as `docs/CONTINUE.md` in the portal folder, and say:

> Read this file fully. Continue the project from "What to do next". Explain simply, in short points. Give me one prompt at a time and tell me what each prompt does. Don't just agree with me, give me reasons.

---

## 1. The project

An online bodybuilding coach (Coach Panda). Two systems:

| | Website | Portal |
|---|---|---|
| Folder | `C:\Users\user\Desktop\coach-website` | `C:\Users\user\Desktop\Train-With-Panda-1.1.0` |
| Built with | Laravel 13, PHP 8.4 | Static site + Supabase (Postgres, Edge Functions) |
| Live at | https://trainwithpanda.com (cPanel, `~/laravel-project`) | https://portal.trainwithpanda.com (Cloudflare Pages) |
| Start new work from | `dev`, then `dev` to `main` | `main` |
| Sends email | Yes, all of it | No, never |

**Portal environments**
- **Dev:** Pasan's own Supabase (`ijmjhwpjiadhroqnpjdr`), https://twp-portal.pages.dev. Test data only.
- **Production:** the coach's Supabase Pro in Singapore (`lvqgcwqpgjmmbmlzpppa`), Pages project `trainwithpanda-portal`, coach's Cloudflare account `821d0b213f5597922f5758f64a11b94d`. Real data.

**How a purchase works:** Stripe payment, website sends a signed (HMAC, key id `prod1`) request to the portal, portal creates the account and returns a one-time setup link, website emails it. The client sets a password, completes the intake, and access starts.

**Packages:** Starter = library, training, activity, progress, education. Pro = Starter + nutrition, supplements. Elite = everything, including check-ins and roadmap.

---

## 2. Live and working

- Website to portal connection: the signing key was fixed on the server on 28 December (`PANDA_SIGNUP_KEY` holds only the part after `prod1:`). **A full live test purchase is still not confirmed**
- Migrations 001 to 050 on production (the release of 049 and 050 applies every migration before them)
- Health log: live and **switched on** (migrations 040 to 042). The legal review of the consent is still open
- View as client, history of access, renewals and refunds (migrations 049 and 050): live on the portal, both switches **off**. The website's half is not released yet
- Today screen: live (migration 043). Clients log the day on Home and see a daily score
- Private photo storage, "Delete client and all data" (keeps invoices)
- Phone and laptop notifications, "Stay signed in", sign out per device
- Fast loading: small separate image files
- Password reset and coach daily summary: live on both systems and **switched on**
- Promo videos are finished in `C:\Users\user\Desktop\TWP-Video\renders`. They show the old client and coach menus. `scripts/demo/capture.mjs` follows the new pages, but was not run again: record again after both sides are live

---

## 3. What to do next

### By hand, no Claude needed
- [x] Signing key fixed on the server, `/forgot-password` opens (28 December)
- [ ] **Then:** a new test purchase of Starter 1-Month with a new email. The setup email must arrive, its link must open portal.trainwithpanda.com, and the client must show Starter with 30 days. Don't advertise packages before this passes
- [x] Website admin, Settings, Coaching portal emails: **Forgot password** is switched on
- [ ] Test it at https://trainwithpanda.com/forgot-password with the test client
- [ ] When that works, add `PANDA_PASSWORD_RESET_URL=https://trainwithpanda.com/forgot-password` to `.env.production` and run `npm run deploy:prod` from a clean `main`
- [x] **Daily summary** is switched on
- [ ] Check that the coach's time zone is set for it
- [ ] Refund the test payment. The coach deletes the test client with "Delete client and all data"
- [ ] Enter the 12 real prices in all currencies, and remove the test price
- [ ] Settings: phone, address, WhatsApp, public email `contact@`, social links, portal address
- [ ] Coach turns on notifications on his phone and laptop
- [ ] Coach saves a recovery email for every client he added by hand
- [ ] Generate the site images in Gemini and save them in `Desktop\TWP-Website-Images`: `tier-starter`, `tier-pro`, `tier-elite`, `consultation`, `shop-hero`
- [ ] Add the free snacks PDF as a draft product, and test that the checkout accepts price 0
- [ ] In `.env.production`, empty `PANDA_SERVER_SECRET_KEY` and `PANDA_BOOTSTRAP_PASSWORD`
- [ ] Two-step login on the Supabase, Cloudflare, GitHub and Stripe accounts

### With Claude Code, in this order
1. Prompt 1: Health log (portal). DONE
2. Prompt 2: Intake check for clients added by hand (portal)
3. Prompt 3: Security warnings (website)
4. Prompt 4: Site images (website)
5. Prompt 5: Client pages (portal). Built with Part C, don't run it again
6. Prompt 6: View as client, access and renewals (both)
7. Prompt 7: Photo and database backups. **Do this before clients upload many photos**
8. Prompt 8: Handover document
9. Prompt 9: Referral program (website, plan first). It can run next to a portal prompt

**Coach's Phase 1 brief (29 December) changes the portal order:**
1. Health log: DONE, live and switched on
2. Part A: Today screen: DONE, live (migration 043)
3. Part B: scheduled reminders: merged to `main` (migration 044). On production since the release of 049 and 050. Steps in `docs/DEPLOY.md`, section 4g
4. Part C: coach's traffic-light list, at-risk alerts, one page per client and client profile (includes Prompt 5): merged to `main` (migration 045). On production since the release of 049 and 050. Steps in `docs/DEPLOY.md`, section 4h
5. A simpler portal for clients (simplification plan, steps 0 to 7): merged to `main`. No migration. On production since the release of 049 and 050. Steps in `docs/DEPLOY.md`, section 4i
   - Bottom tabs Today, Train, Eat, Progress and Coach. Starter has no Eat. The rest is behind the profile picture
   - The old Activity page is now "Daily records" in Progress. All old links and notification taps still work
   - A new client is asked for one thing at a time in the first two weeks
   - Live test on dev: `npm run test:live:simple:dev`. It counts the taps for Starter, Pro and Elite
6. Part D: the short weekly check-in: merged to `main`. On production since the release of 049 and 050. Migrations 047 and 048, so the database goes first: `db:push:prod`, then `deploy:prod`. Steps in `docs/DEPLOY.md`, section 4k
   - The client sees what the portal already knows and adds only a feeling, a weight, photos and a note. Missing data says "Not logged"
   - The coach reads both weeks, the photos and the health changes on one page and answers. The next check-in that waits opens by itself
   - Old check-ins stay readable. A half-finished check-in is saved while the client types
   - A client's time zone comes from their own device at the first sign-in. When they travel, they are asked before it changes
   - Live test on dev: `npm run test:live:checkin:dev`
   - **Voice replies from the coach are planned for later.** Nothing is built for them; their place on the coach's page is marked in the code (section 4k)
   - Still open: a native speaker checks the new Arabic (DRAFT list in `docs/DEPLOY.md`)
7. The coach's side of the plan (steps 8 to 10): merged to `main`. On production since the release of 049 and 050. Migration 046 and a changed Edge Function (`panda-accounts`), so the database goes first: `db:push:prod`, then `deploy:prod`. Steps in `docs/DEPLOY.md`, section 4j
   - Overview, Clients, Messages, Plans and Library on phone and laptop. Packages, invoices, contact details and Settings are behind the profile picture. All old links and notification taps still work
   - Overview shows only who needs the coach today. The client list changes nothing by itself. One client has six parts
   - "Add client" has six fields. The intake fills the empty ones, and the coach chooses where the two differ
   - Unfinished drafts are a number in Plans, not in the bell. Plan days are folded and Save plan stays in view
   - Live test on dev: `npm run test:live:coach:dev`. It counts the coach's taps
   - Still open: a native speaker checks the new Arabic (DRAFT list in `docs/DEPLOY.md`); the tables on Foods and Invoices still scroll sideways on a phone
8. Access and renewals (Prompt 6): before the first 30-day client expires. The plan has five parts; the owner approved it on 31 December
   - **All five parts are built. Every switch is off, everywhere**
   - Portal: A and B are live on production (migrations 049 and 050). **C, D and E are built on dev**, on `feat/access-rules` (migrations 051, 052 and 053), one commit each. Not pushed, not merged, not on production
   - Website: B to E are on `feat/access-renewals` (three migrations). Not pushed, not merged, not released
   - Steps in `docs/DEPLOY.md`: 4l view as client, 4m renewals and refunds, 4n package credit, 4o emails before access ends, 4p the 14-day rule
   - A, View as client: a bar on every page, read-only, and every view is written down for the coach. No switch
   - B, a client who buys again gets the days added; a full refund takes the days of that order back; a partial refund, a lost dispute and unclear cases wait for the coach on Overview. Every change is in "History of access", and the coach can correct it. One order never counts twice. A deleted client can buy again as a new client
   - C, another package: what was paid for the unused days becomes days of the new package. A cheaper package starts after the dearer days; "Switch now" is a button for the coach. The switch is only in the portal
   - D, emails 14, 7 and 2 days before the last day, each once and none after a renewal. The Renew button opens the right package, and the order reaches the right client also with another email
   - E, a buyer who never sets a password: reminders on days 3, 7 and 12, and access starts 14 days after the payment. Only for orders placed while the website's switch is on. **The texts are a DRAFT: a lawyer must approve them before it is switched on**
   - Tested on dev with Stripe test payments: the three examples in AED, upgrade, cheaper package, emails once and none after a renewal, and a buyer who never sets a password. Not tried live: a lost dispute, which only the automatic tests cover
   - **Order of release:** the live test purchase in "By hand" passes and the real prices are in; then the portal (database, then deploy); then the website; then the switches one at a time, the portal's before the website's: renewals, refunds, credit, emails before the end, and last the 14-day rule
   - The text "10% discount on your next renewal" stays on the home page. The discount itself is built later, with the referral program (Prompt 9). Until then the Renew button charges the full price
   - Still open: a native speaker checks the new Arabic; a lawyer reads the refund rule, the 14-day rule and their emails. Two sentences in the starter terms don't fit the 14-day rule: coaching starts "after we have agreed a start date", and a full refund "before your coaching has started"
Photo backups (Prompt 7) can go in between, before many clients upload photos.

Portal prompts must run one after another, not at the same time. A website prompt can run next to a portal prompt.

### Later ideas
- Coach can reset his own password safely (email link + authenticator code)
- Meal reminders (off by default, never "you missed a meal"). The weekly check-in reminder is part of Part B
- Mobile app, only when clients ask for it. Decided 28 December: for now clients add the portal to their Home Screen

### Not code, but needed
- A native speaker checks all Arabic text (listed in `docs/DEPLOY.md`)
- A lawyer reads the privacy, terms and returns pages: health data, photos, storage in Singapore, backups, and the health log consent

---

## 4. The prompts

### Prompt 1: Health log (portal folder). DONE, don't run it again
*What it does: clients can report an injury or illness, and the coach gets a warning when he edits that client's plan.*

```
Build a HEALTH LOG on dev. New branch from main: feat/health-log.
Don't merge or touch production. Read CLAUDE.md and
docs/DEPLOY.md first.

It is separate from the intake, which stays locked as the
original record.

DATA: three new tables, not the general records table: issues,
history (a copy of every version), and coach-only notes. All
writing goes through database functions that check the person,
the values and the version. RLS: a client reads only their own
issues and history, and never receives the coach's notes.

CLIENT, in every package
- Health page: current problems, past problems, "Report a
  problem". Fields: type (injury, illness, pain, limitation),
  body area, side, start date, effect on training (none / some
  exercises are harder / can't do some exercises / can't train)
  and a note of up to 2,000 characters.
- Update, mark as resolved with a date, "It's back" (reopens the
  same entry), "Entered by mistake" (leaves the list, stays in
  the history). No deleting.
- The weekly check-in asks "Anything changed with your health?"
  with a link. Save the check-in draft first.
- Safety text: "This is not medical advice, and your coach may
  not see it right away. In an emergency, call your local
  emergency number or get medical help now."
- One-time consent before the first report, saved with its
  wording, language and date. Mark it DRAFT for legal review.

COACH
- Current issues, past issues, history, a private note and
  "Mark as seen". He can add an issue for a client, marked
  "Added by coach" and visible to the client.
- New, worse or returned issues go on his attention list until
  marked as seen. The database decides what counts as worse.
- A warning in the training, cardio and nutrition editors and
  when assigning a plan. Plans can be shared, so list every
  affected client. It warns but never blocks saving.
- Clients don't see whether he has seen a report.

RULES
- Push alert: "A client update needs your attention." Never
  mention health. Several reports in a row give one alert.
- If the log can't load, say so. Never show "no issues".
- "Delete client and all data" removes all of it.
- Don't slow down Home or the exercise library.
- Arabic: DRAFT, listed in DEPLOY.md.

Run the full suite, then db:push:dev and deploy:dev. Test live
with temporary accounts, including that one client can't read
another's entries or the coach's private note.

Then stop. Report what changed, the test results, phone
screenshots, what I must check, and the production steps.
```

### Prompt 2: Intake check (portal folder)
*What it does: checks that every client is asked for the health intake, however they were added.*

```
REPORT ONLY. Change nothing.

When the coach adds a client by hand, does that client get the
intake form at first sign-in, the same as a website client?
- Show the code that decides when the form opens and when it is
  skipped, for example by client status or package.
- Can a client reach the portal without submitting an intake?
- What does the coach see for a client with no intake?
- If there is a gap, propose the smallest fix so every new
  client must complete it. Say what should happen to existing
  clients who never did.
```

### Prompt 3: Security warnings (coach-website folder)
*What it does: shows which of the GitHub warnings are real risks for the live site.*

```
REPORT ONLY. Change nothing.

GitHub reports 31 vulnerabilities (2 critical, 3 high). Run
composer audit and npm audit, and list the critical and high
ones first. For each:
- the package and version, and what the problem is
- does it run on the live site, or only when building/testing?
- can a visitor really reach it on our site?
- the version that fixes it, and could the update break
  anything?

Then propose the smallest safe update, with tests and release
steps. Don't update anything yet.
```

### Prompt 4: Site images (coach-website folder)
*What it does: adds the shop hero, replaces the consultation popup photo, and prepares the three package images.*

```
Start from the latest dev. New branch: feat/site-images. My new
images are in C:\Users\user\Desktop\TWP-Website-Images.

1. Make web copies in an "optimised" folder there: tier images
   cropped to 1600x640 WebP under 200 KB. I upload those in
   admin myself.
2. SHOP PAGE: its hero has no image. Add shop-hero as the
   background, with a dark overlay so the title stays easy to
   read. Crop it properly for desktop and mobile. Check whether
   product pages, cart and checkout use the same hero, and tell
   me before changing those.
3. Replace the "Start Consulting" popup image with
   consultation, cropped to the size it really needs.
4. If any of these is managed in admin, tell me instead of
   changing code. Don't change the home page hero.
5. List every other public image showing face masks or "keep
   your distance" signs, with its page and size. Don't change
   those yet.

CSS goes in custom-overrides.css only. Show me desktop and phone
screenshots. Don't merge or push.
```

### Prompt 5: Client pages (portal folder, after Prompt 1 is live)
*What it does: gives the coach one page with everything about a client, and shows clients their own package and dates.*

```
Build two pages on dev. New branch from main: feat/client-pages.
Don't merge or touch production. First show me a short plan with
the screens and any decisions, and wait for my OK.

1. COACH: one page per client, opened from the Clients list.
   Identity, contact and recovery email, registration date,
   package, access start and end, intake with its date, current
   and past health issues, current plans, full plan history with
   dates, check-ins, progress, photos, messages link, invoices
   and private notes. Load each part only when it is opened.
2. CLIENT: a profile page with their details, package and what
   it includes, access end date, days left, and their submitted
   intake with its date.

Private notes must never reach a client's browser; add a test.
Keep Home and the library as fast as now. Arabic: DRAFT.

After my OK: build, run the full suite, deploy:dev, then report
with screenshots and the production steps.
```

### Prompt 6: View as client, access and renewals (portal folder). Planned and built, don't run it again
*What it does: makes "view as client" safe and visible, and lets returning clients renew without the coach doing it by hand.*

```
PLAN ONLY first. You may read the website repo at
C:\Users\user\Desktop\coach-website, but don't edit it yet.

1. VIEW AS CLIENT: a clear banner while the coach is viewing,
   read-only by default, and a log entry with who and when. He
   must never be able to change health answers or consent.
2. ACCESS START: if a client never sets a password, access
   starts 14 days after purchase. Explain what they are told.
3. RENEWALS: a returning buyer currently gets email_exists.
   - Same tier: extend from the current end date, or from today
     if it has expired.
   - Different tier: credit the unused time by VALUE, not days,
     so nobody can buy cheap days and move them to a dearer
     package. Show worked examples in AED.
   - The same order must never extend twice. Refunds: propose
     what happens.
4. Which emails does the website need for this?

Report the design, changes in each repo, migrations, tests,
risks, deploy order and the decisions you need from me. Stop.
```

### Prompt 7: Backups (portal folder)
*What it does: keeps encrypted copies of the photos and the database in the coach's own Cloudflare storage.*

First, by hand: in the coach's Cloudflare, create a private R2 bucket `twp-photo-backup` and a token for that bucket only. In production Supabase, create a separate secret key named `backup`. Put them in `.env.production` and in Bitwarden (steps in `docs/DEPLOY.md`), then run `npm run media:backup:prod` once.

```
Set up automatic backups. Plan first, then wait for my OK.

- A weekly GitHub Action exports the production database and
  copies both photo buckets to the coach's R2 bucket, encrypted.
- Keep weekly copies for 12 weeks and monthly copies for 6
  months. Delete older ones automatically.
- Email me if a backup fails or doesn't run.
- A monthly test restores the latest backup into a safe place,
  never into production, checks the counts, then deletes it.
- Never print secrets. List every secret GitHub needs, with the
  smallest permission that works.
- Write clear restore steps in docs/DEPLOY.md.
```

### Prompt 8: Handover document (portal folder)
*What it does: writes one "start here" document for you or any future developer.*

```
Write docs/HANDOVER.md, in plain English, with no secret values:
what the website and portal are and how a purchase flows; dev
and production and who owns each account; every npm command and
what it does; how to ship a change step by step; a list of every
secret by NAME, where it lives and how to replace it; the rules;
and what to do if a deploy breaks, a migration fails, a key
leaks, a client asks for deletion, or photos must be restored.
Link to the existing docs. Under 10 pages. Use a branch.
```

### Prompt 9: Referral program (coach-website folder)
*What it does: plans a "bring a friend" system. The coach must decide the rewards first.*

```
PLAN ONLY. Change nothing. You may read the portal repo at
C:\Users\user\Desktop\Train-With-Panda-1.1.0, but don't edit it.

Design a REFERRAL PROGRAM for coaching packages.
- Each paying client gets a personal link and code.
- The friend gets a discount on their first package.
- The referrer gets a reward only after the friend's payment is
  past the refund period. A refund cancels the reward.
- Compare reward types: discount on the next package, free
  extra days, or a gift product. Recommend one, with reasons.
- Block abuse: own code, same email or card, existing clients,
  stacking with other discounts. Set a yearly limit.
- Admin: on/off switch, amounts, list of referrals and rewards,
  manual approve or cancel.
- Never show a client who used their code by name, or any
  health or package details.
- Works in every currency. Discounts are calculated on the
  server and match what Stripe charges.
- How the client finds their link, given that the website sells
  and the portal is where clients sign in.

Report the design, database changes, changes in each repo,
tests, risks, size of the work and the decisions you need from
me and the coach. Then stop.
```

### Prompt 10: Daily tracking, from the coach's Phase 1 brief. Parts A and B are built; use Parts C and D for the next steps
*What it does: plans the Today screen, reminders, traffic-light list and one-screen check-in as one system. It builds nothing.*

```
PLAN ONLY. Change nothing. First tell me which parts of this
already exist in the portal (habits, steps, water, supplements,
meals, attention list, check-ins) so we extend them and never
keep the same number in two places.

GOAL: a client logs the day in under 15 seconds. The coach sees
who needs help in one look.

PART A - TODAY SCREEN (client Home)
- Daily score ring. It counts only what the client's package
  and assigned plans include, so Starter can reach 100%.
- Supplements by morning, pre-workout, post-workout, evening,
  with "Mark all taken" and undo.
- Each planned meal: Followed, Swapped or Missed. Not answered
  is its own state, never counted as "Missed" in the text.
- Steps and water: progress bar, +1,000 steps, +500 ml, undo,
  and typing an exact number.
- Workout done, if one is planned for today.
- Busy Day: a smaller target set by the coach that protects the
  streak, with a weekly limit.
- Can fix yesterday, nothing older. "Today" follows the client's
  own time zone. Taps feel instant and are never lost or doubled
  on a weak connection.

PART B - REMINDERS (uses the push system we have)
- Off by default. The client picks which ones and what time.
- Only if the task isn't done. At most 2 a day. Quiet at night.
- Pause for illness, travel or Ramadan.
- Generic text. Never "you missed a meal".

PART C - COACH OVERVIEW
- One list: green 80%+, yellow 50-79%, red under 50% or 3 days
  with no log. Also show words, not only colours.
- Grey "New" for the first 7 days. Paused clients are left out.
- Show "not logging" separately from "logging but not
  following", because they need different help.
- Day 2 without a log: a gentle nudge to the client. Day 3: the
  client appears on the coach's attention list. One daily
  summary for the coach, not one alert per client.
- One tap to message in the portal, or open WhatsApp with his
  own app (a normal link, no WhatsApp API).
- Coach page per client and client profile page.

PART D - WEEKLY CHECK-IN ON ONE SCREEN
- Meals %, supplements %, average steps, weight trend and
  photos together, with a voice reply up to 2 minutes, stored
  privately and deleted with the client. No video yet.

RULES: scores are calculated in the database. RLS on all new
data. "Delete client and all data" covers it. Home must stay as
fast as now. Arabic DRAFT. No WhatsApp API.

Report: what exists, the score formula with 3 worked examples,
the data design for all parts, simple screen sketches, tests,
risks, size of each part, and the decisions you need. Stop.
```

---

## 5. How to put work live

**Portal** (from a clean, pushed `main`; type the project ref yourself):
```
git switch main
git pull --ff-only origin main
git merge --ff-only BRANCH-NAME
git push origin main
npm run db:push:prod      only if there is a new migration
npm run deploy:prod
```
The dry run of `db:push:prod` must list only the new migration. Tell the coach before you deploy.

**Website:** branch to `dev`, wait for the GitHub checks, then `dev` to `main`, wait again. Then on the server:
```
cd ~/laravel-project
git status                (must be clean)
git rev-parse HEAD        (save it, it is the undo point)
php artisan down
git pull --ff-only origin main
php composer.phar install --no-dev --optimize-autoloader
php artisan migrate --force
php artisan optimize
php artisan queue:restart
php artisan up
```

---

## 6. Rules

- Dev first, production second. Dev and production never share a secret
- Secrets live only in Bitwarden, Supabase secrets and the server's `.env`. Never in a chat, screenshot, document or git
- Never run `php artisan key:generate` on the live server. `APP_KEY` must never change
- Never delete a user in the Supabase dashboard, because that deletes invoices too. Use "Delete client and all data"
- Never run `push:keys:prod` again without a reason. It stops notifications on every device
- Website CSS goes in `custom-overrides.css` only
- Never retry old failed email jobs on the live server
- The coach never puts private things in a "hidden" article
- If the coach forgets his password: `npm run coach:reset:prod`
- Changing the `noreply@` password means updating the website's server `.env` at the same time
