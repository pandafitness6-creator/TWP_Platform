# The coach's handbook

The source of "Train With Panda - Coach Handbook" (PDF). The reader is the coach: busy and not technical.

| Folder | What is in it |
|---|---|
| `content/` | The text, one file per part, the look (`style.css`), the edition and the coverage list |
| `shots/` | The pictures, all taken by the scripts |
| `scripts/` | The scripts that make demo people, take the pictures and build the PDF |
| `COVERAGE.md` | Every page and action with its section and page. Written by the build |

## Change a text

1. Edit `content/*.md`.
2. `node docs/handbook/scripts/build.mjs --pages`

The PDF goes to `Desktop\TWP-Guides` (or `HANDBOOK_OUT`). `--pages` also saves every page as a picture in `.work/pages`:
look at them. The build stops when a picture is missing or not used, a link goes nowhere, a page is too full or an action
has no section. `--draft` builds anyway, into `.work`.

How the text is written: `# Part {#id}`, `## Section {#id} @portal`, `### Heading`, `1. step`, `- point`, `! take care`,
`i good to know`, `> where`, tables, `**button**`, `[text](#id)` and `:: picture | caption ; picture | caption`. An empty
line ends a block. A block stays together on one page. `===` starts a new page. The number of a step is the number of the
red ring in the picture.

## Take the pictures again

Needs Chrome, PHP and the website's folder next to this one (`..\coach-website`, or `HANDBOOK_WEBSITE`).

1. On dev, switch the access features on: `npm run renewals:on:dev`, `refunds:on:dev`, `credit:on:dev`, `expiry:on:dev`,
   `startrule:on:dev`.
2. `node docs/handbook/scripts/run.mjs all.mjs` takes everything again, about 20 minutes.
   One scene: `node docs/handbook/scripts/run.mjs scenes/coach.mjs "^k-menu$"`.
3. `node docs/handbook/scripts/run.mjs clear.mjs` removes the demo people and everything they made.
4. Switch the five features off again, in the other order. Stop the local website (its process number is in
   `.work/site.log`).

## What the scripts may touch

- Dev only: `run.mjs` reads `.env.local` and stops for the production project. No value is printed.
- The website runs from its own folder but with an empty database, its own storage and a mail catcher in the temp folder.
  Nothing in the website's folder changes and no email leaves the computer. Stripe must be in test mode, or it stops.
- Demo people only (`@example.com`). Other test accounts on dev are taken out of the pictures.
- The website's real admin address is in no picture and no text. Start passwords and codes are made unreadable.
