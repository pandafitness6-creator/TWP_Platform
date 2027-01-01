# src/js — the portal's JavaScript, in execution order

`scripts/assemble.mjs` concatenates these files, in `manifest.json` order, into the page's single inline `<script>`. Each file replaces its `/*@js src/js/<file>*/` line in `src/portal.template.html`.

The files are classic-script code, not ES modules. They share no top-level variables: every file is one or more self-contained top-level statements, and modules talk to each other only through `window.Panda*` / `window.PANDA_*`.

## Rules

- **Order is execution order. Don't reorder files.** Several files read globals set by earlier files while they load: data mutations, `PandaUI` before `PandaAnatomy` and `PandaAccountUI`, the i18n dictionary snapshot. `26-portal.js` starts the app and must stay last. See PLAN.md §4.3.
- **Keep 13-seed-coaching-recipes.js and 26-portal.js whole.** Each is one closure whose parts share private variables.
- **Each file ends with exactly one newline.** `assemble.mjs` removes it, and stops with an error if it is missing or doubled.
- **Don't reformat, and never write `</script` in a file.** The output is checked byte-for-byte. `assemble.mjs` rejects `</script`, because it would end the inline script early.
- **Files 03, 10, 12, 13, 14 and 16 contain data markers** of the form `window.PANDA_MEDIA=/*@data src/data/panda-media.json*/null;`. `assemble.mjs` replaces the marker and its `null` with the file from `src/data/`. The `null` keeps every file valid JavaScript for editors and linters; a marker without it is rejected.
- After any edit, run `npm run assemble` and compare the printed sha256.

## Files

The "Lines" column gives the line numbers of the v0.9.16 standalone.

| File | Lines | Contains |
|---|---|---|
| 01-resolve-asset.js | 4609 | `PANDA_RESOLVE_ASSET`: media-key resolver with its embedded index (`build.mjs` writes file addresses into it; a second argument `'m'` or `'s'` asks for the smaller copy) |
| 02-config.js | 4610–4612 | `PANDA_CONFIG`: public connection settings (`build.mjs` replaces it) |
| 03-media-cast.js | 4613–4620 | `PANDA_MEDIA`, `PANDA_CAST`, `PANDA_LOGIN_VIDEOS` (data markers) |
| 04-login-video.js | 4621–4738 | `PandaLoginVideo` |
| 05-experience.js | 4739–4776 | `PandaExperience`: language and imagery preferences |
| 06-brand.js | 4777–4779 | `PandaBrand`, plus the favicon update |
| 07-framing.js | 4780–4812 | `PandaFraming`: subject-aware photo cropping |
| 08-arabic.js | 4813–5321 | `PANDA_ARABIC` base dictionary and its first extension |
| 09-i18n.js | 5322–5391 | `PandaI18n`, with its dictionary extensions |
| 10-plan-data.js | 5392–5397 | `PANDA_AR_ARTICLES`, `PANDA_PLAN_LIBRARY`, `PANDA_CARDIO_TEMPLATES`, `PANDA_SUPPLEMENT_PLANS` (data markers), cardio-into-plan merge |
| 11-studio.js | 5398–5411 | `PandaStudio` (also sets `PANDA_AUTHORED_AR`) |
| 12-catalogue.js | 5412–5425 | `PANDA_ARTICLE_IMAGES`, `PANDA_CATALOGUE`, `PANDA_EXERCISE_CATEGORIES`, `PANDA_LIBRARY_EXTENSION`, `PANDA_CARDIO_EXTENSION`, `PANDA_SEED_BASE` (data markers), catalogue merges |
| 13-seed-coaching-recipes.js | 5426–5599 | One shared closure: `PandaEducationUpgrade`, `PandaCoaching`, `PandaRecipes`, `PandaSeed`, and `PANDA_RECIPE_SEED`, `PANDA_RECIPE_INGREDIENTS`, `PANDA_EDUCATION_095` (data markers) |
| 14-cardio-options.js | 5600–5604 | `PANDA_CARDIO_METHODS`, `PANDA_CARDIO_INTENSITIES`, `PANDA_CARDIO_DEFAULTS` (data markers) |
| 15-services.js | 5605–5674 | `PandaServices`: local state and records |
| 16-cloud.js | 5675–5827 | `PANDA_TIMEZONES` (data marker: country → IANA zones), `PandaCloud`: Supabase connection, client access expiry rules, and `clientText`: which sentences of a note are for the coach only (the same patterns as `panda_private.client_text()` in migration 054) |
| 16-media.js | — (new, media storage) | `PandaMedia`: photo preparation (resize to 1600 px and a 400 px thumbnail, JPEG re-encode, metadata check), upload to Storage, signed links that re-sign when they expire, lazy image slots |
| 17-chat-badge.js | 5828–5842 | `PandaChatBadge` |
| 18-chat.js | 5843–5901 | `PandaChat` |
| 19-guides.js | 5902–6102 | `PandaGuides`: exercise technique guides |
| 20-attention.js | 6103–6125 | `PandaAttention` |
| 21-selects.js | 6126–6162 | `PandaSelects`: enhanced select controls |
| 22-ui.js | 6163–6292 | `PandaUI`: shared UI helpers |
| 23-anatomy.js | 6293–6358 | `PandaAnatomy` |
| 23-push.js | – (new) | `PandaPush`: notifications on this device (Settings panel, permission, opening the page a notification points to). The service worker, manifest and icons are in `src/pwa/` and only the published build has them |
| 24-account-ui.js | 6359–6416 | `PandaAccountUI`, plus a dictionary extension |
| 25-calories.js | 6417–6440 | `PandaCalories` |
| 25-intake.js | – (new) | `PandaIntake`: the client intake questionnaire (six-step form, read-only view, when it shows), the coach's read-only view (health flag, intake state, reopen rules), plus its dictionary extensions. Styles in `src/css/10-intake.css` |
| 25-today.js | – (new) | `PandaToday`: the Today card on Home (daily score, supplements, meals, steps, water, workout, Busy Day, undo). Shows a tap at once and keeps it in a queue in this browser until the server has it. Reads and writes only through `PandaCloud.todayRPC` (migration 043). Styles in `src/css/13-today.css` |
| 25-health.js | – (new) | `PandaHealth`: the health log (the client's page and forms, the coach's dialog, attention items, plan warnings, the check-in question). Draws and asks for nothing while the health log is switched off (`PandaCloud.healthOn`, migration 041). Reads and writes only through `PandaCloud.healthRPC`, apart from the portal's data. Styles in `src/css/12-health.css` |
| 25-reminders.js | – (new) | `PandaReminders`: the client's reminders in Settings > Notifications (kinds, times, one line per meal of the plan, the pause and the pause for Ramadan), the one-time offer in the Today card and the row on Eat. Reads its settings when Settings opens, through `PandaCloud.remindersRPC` (migrations 044 and 055). Styles in `src/css/14-reminders.css` |
| 25-overview.js | – (new) | `PandaOverview`: the coach's clients by colour on the Overview page (groups, filters, search, the reason for each colour), the attention items for clients who stopped logging, the WhatsApp link. Shows what `panda_overview` (migration 045) answers, through `PandaCloud.overviewRPC`. Styles in `src/css/15-overview.css` |
| 25-plans.js | – (new) | `PandaPlans`: an empty plan, a clean copy for anybody (no client's name, description or notes), a copy for one client, who uses a plan, who still waits for one ("Needs a plan") and who has a standard plan |
| 25-access.js | – (new) | `PandaAccess`: orders and refunds that wait for the coach (the card on Overview), and "History of access" on a client's page with its corrections, and the choice between the new package now, later or only its days (migration 051), and the day an access begins by itself (migration 053). Coach only. Reads and writes only through `PandaCloud.accessRPC` (migration 050), and refuses to write while the coach views as a client. Styles in `src/css/15-overview.css` |
| 25-client-plans.js | – (new) | `PandaClientPlans`: plans made for one client (`client_id` in the plan, migration 057): the plans on the client's page, the window to choose one, the client above an editor, the filters of the plan lists, deleting a plan, and what was typed and not saved yet. The saving is in 26-portal.js. Styles in `src/css/17-coach.css` |
| 25-client.js | – (new) | `PandaClientPage`: the coach's page of one client (`#/client?id=…`). A part is drawn, and its data asked for, only when it is opened. Also the list of what a package includes, for the client's own profile. Styles in `src/css/15-overview.css` |
| 25-tabs.js | – (new) | `PandaTabs`: the client's tabs (Today, Train, Eat, Progress, Coach), the rows and the way back of each tab's pages, the menu behind the profile picture and the one-time note about what moved. What a client may open is decided in 26-portal.js. Styles in `src/css/16-tabs.css` |
| 25-checkin.js | – (new) | `PandaCheckin`: the weekly check-in. The client's short form with its draft and photos, the coach's page with a reply (`#/review?id=…`) and the list (`#/reviews`). The numbers of a week come from `PandaCloud.checkinWeek` (migration 048), asked for when a page opens. "VOICE LATER" marks the place for voice replies. Styles in `src/css/18-checkin.css` |
| 25-coach.js | – (new) | `PandaCoach`: the coach's tabs (Overview, Clients, Messages, Plans, Library), the way back, the two pages that list other pages (`#/all-plans`, `#/sources`) and what is behind the coach's profile picture. Styles in `src/css/17-coach.css` |
| 26-portal.js | 6441–7064 | `PandaPortal`: the app, routes and rendering; **starts the app** |
