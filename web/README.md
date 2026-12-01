# APCCMMA Web Planner

A static site for planning Masses and Praise & Worship nights from a browser, hosted on Vercel. Plans, songs, users and linked
laptops come from the cloud API in `api/` (code in `server/`), backed by Neon Postgres. Every page asks the server who is signed
in, and the planner needs an account from your church's admin. The desktop app is not part of this folder.

## Sign-in

- Accounts are created by a church's first admin with `server/scripts/create-admin.mjs`, run in a terminal. Set
  `DATABASE_URL` in that terminal only, for example `set DATABASE_URL=...` in Command Prompt, and close the window afterwards.
  The script asks for the password at a hidden prompt, so it stays out of the shell history.
- Each new account must change its password the first time it signs in. Passwords are at least 10 characters.
- The API needs `DATABASE_URL` and `TOKEN_SECRET` (at least 32 characters) set in Vercel. Neither is in the repo.
- Local testing without Vercel: `node server/test/local-server.mjs`, then open http://localhost:8888. It uses a test database
  in memory and its own test accounts. It is not a substitute for `vercel dev` with the real Neon database.

## Pages

| Page | File |
| --- | --- |
| Plans | `index.html` |
| Sign in | `login.html` |
| Mass plan editor | `plan/mass.html` |
| Praise & Worship editor | `plan/praise.html` |
| Song list | `songs.html` |
| Devices & sync | `devices.html` |

`js/sample-data.js` holds only the fixed templates (the Mass steps, the earlier Praise & Worship layout, song categories and
languages). Everything else comes from the API.

`js/lineup-templates.js` is the Praise & Worship lineup (the laptop's twelve slots, with its keys and groups), the four parts
of the Holy Mass, and the song picker's categories. It is a byte-for-byte copy of `shared/lineup-templates.js`, which the
laptop and the API use: change the shared file, copy it over this one, and `shared/lineup-templates.test.js` checks they
match. A Praise & Worship plan opens in that lineup. A plan the earlier editor saved (steps keyed `1` to `12`) keeps its
old layout. `js/song-picker.js` is the song dialog both editors open: Holy Mass and Praise & Worship tabs, category buttons,
and it starts on the plan's own tab and the step's own category. `songs-list` takes the same filter as
`?serviceType=praise_worship&category=joyful`; the editors load the whole list once and narrow it on the page.

A Holy Mass plan also saves its language (`EN`, `TL` or `CEB`, for the readings and responses) and its Holy Mass schedule as the
laptop keeps it, all in the plan body: `massTime` as typed (`6:00 AM`) and `massLanguage` (`English`, `Cebuano`, `Tagalog` or the
parish's own). The slot and section names in Tagalog and Cebuano are in `js/mass-language.js`, a copy of the laptop's
`shared/mass-language.js` that a test keeps equal. The schedule rules (reading a typed time, the order of a day's Holy Masses, and
the clash of two Holy Masses at one time on one date) are in `js/holy-mass-schedule.js`, a byte-for-byte copy of
`shared/mass-schedule.js`; change the shared file and copy it over. `js/schedule-ui.js` draws the fields, the taken-time warning
with Open Existing, the editor's switcher and the calendar badges; `js/plan-calendar.js` lays out the Plans page's month calendar.

A Praise & Worship song step can save the key it is sung in for that plan (`keyTransposed`), which leaves the song in the church's
list as it is. A reading slot saves a short title and its type (`contentType`: `scripture`, `prayer` or `announcement`). The words of
the laptop's Content Hub never reach the website. Both fields live in the plan's JSON body, so they need no database change, and a laptop
push keeps them while the step still holds the same song or title. The desktop app does not read either field yet.

Any song, typed text or Content Hub entry can go in any step of either planner, and a step can hold several. Each one is its own item with the
step's `slot` or `slotId`, and an item can carry `contentType` (`song`, `hub_item` or `text_note`), `contentHubId`, `title` and `durationMinutes`.
A laptop slot still holds one item: on a pull the second song becomes an additional item beside it, and a laptop push restores the web fields
(`restoreWebFields` in `server/lib/plan-sync.js`).

Each plan has its own web Content Hub in `contentHubItems`, in the plan's JSON body: `id`, `type`, `title`, `category`, `text` and `speakerNote`. The dialog
and the standard texts are in `js/slot-ui.js` and `js/content-hub.js`; check those texts against the approved Roman Missal before use. A step saves only
the entry's title and id. The words come down to linked laptops with the plan and are kept there as notes in the Content Hub (`electron/web-hub-notes.js`), so
Go Live can project them. A website with this code must be live before a laptop release that sends `contentHubId` back.

## Light and dark theme

Every page has a light and a dark theme. The switch under the account box in the sidebar offers Light, Dark and System. System is the default and follows
the browser's `prefers-color-scheme`, including when the device changes theme while the page is open. A Light or Dark choice is kept in this browser's
`localStorage` (`apccmma.theme`), and choosing System removes it. The sign-in page follows the same choice but has no switch.

`js/theme-init.js` sets `data-theme` on `<html>` before the page paints, so a page never flashes the wrong theme. It must stay a plain `<script src>` in each
page's `<head>`, before the stylesheets, with no `defer` or `type="module"`. It is a file and not an inline script because the Content Security Policy
allows scripts from the site only. The dark colours are in `:root` in `css/planner.css` and the light ones in `:root[data-theme='light']`. A new colour
token needs a value in both: `server/test/web-theme.test.mjs` checks this.

## Logo and icons

`img/logo.png` (256×256), `favicon.ico` (16, 32 and 48 px), `favicon.svg` and `apple-touch-icon.png` (180×180, on a cream
background) are all made from the parish logo, `build/Logo.png`, the same file the desktop app uses. `favicon.svg` only wraps
a 64 px copy of that PNG: the logo has no vector original. If the logo changes, make these files again from the new
`build/Logo.png`. The sign-in page and the sidebar show the logo in a light `.brand-mark` tile (`css/planner.css`), because its
black lettering does not show on the dark pages.

## Run it locally

The pages use JavaScript modules, which browsers do not load from `file://`. Serve the folder over HTTP instead, from the
repo root:

```sh
npx serve web
```

or, with Python:

```sh
python -m http.server 8000 --directory web
```

Then open the address it prints (for example http://localhost:3000 or http://localhost:8000).

## How the site and the API fit together

- `vercel.json` publishes `web/` as the site. There is no build step.
- `api/[name].js` is one Vercel function that serves every API route: `/api/<name>` runs `server/functions/<name>.js`. Only the
  names listed in `server/lib/vercel-adapter.js` are served; any other name gets 404.
- Desktop apps released before the move to Vercel call `/.netlify/functions/<name>`. `vercel.json` rewrites that path to
  `/api/<name>`, so those laptops keep syncing. Keep that rewrite until every church laptop has updated.
- `vercel.json` also sets the security headers (Content-Security-Policy, no framing, nosniff) and `no-store` on the API.
- `.vercelignore` keeps the desktop app, its resources, the tests and the admin scripts out of the upload.

## Deploy to Vercel

- **From Git:** when the Vercel project is connected to this repository, a push to `main` deploys. Leave the framework preset as
  Other; `vercel.json` sets the install command, the build command and the output folder.
- **From your computer:** install the Vercel CLI (`npm install -g vercel`), run `vercel login` and `vercel link`, then from the
  repo root run `vercel` for a preview and `vercel --prod` to publish.

## Before deploying

1. In Vercel (Project Settings, Environment Variables), set `DATABASE_URL` (the Neon connection string) and `TOKEN_SECRET`
   (at least 32 random characters) for Production and Preview. Neither is in the repo, and neither should be pasted into a
   file or a chat. Changing `TOKEN_SECRET` signs everyone out and unlinks every laptop, so set it once.
2. Set the function region (Project Settings, Functions) to the region nearest the Neon database, so each query does not cross
   an ocean.
3. Run the site locally against the Neon database with `vercel dev` (`vercel env pull` copies the variables for that session).
   Check: wrong password, unknown user and correct password behave as described under Sign-in; five wrong passwords lock the
   account; a viewer cannot open Users; the first admin can add, reset and unlock a user; and an admin can make a link code on
   Devices & sync that a laptop accepts.
4. Run the tests: `node --test server/test/*.test.mjs`.

## Rules for this site

- No lyrics and no Bible text. Songs are titles, categories, languages and keys; readings are references only.
- No scripts from other sites, apart from the Google Fonts stylesheet. No analytics.

## Phone layer (Holy Mass editor)

`plan/mass.html` carries `data-mobile-app`. At 760px wide or less `js/pwa-init.js` sets `html.mp-on` and `css/planner-mobile.css` + `js/mass-mobile.js` turn the editor into an app: top bar with sync status, date/Mass strip, slot cards (drag grip, ⋯ menu), bottom-sheet picker, bottom dock (Save & Push to Booth). Wider screens are unchanged.

- Rules live in `js/mass-mobile-model.js` (no DOM; tested by `server/test/web-mass-mobile.test.mjs`).
- Every change is kept as a draft in `localStorage` (`apccmma.web.draft.mass.<planId>`), found again on open, and removed after a save. No credentials are stored. Nothing reaches the booth laptop until Save & Push to Booth / Save plan.
- A push attempted offline is queued and retried on reconnect (backoff, and on `online` / tab focus).
- PWA: `manifest.webmanifest`, `sw.js` (shell only, network-first, never `/api`), icons in `icons/`. Cold start offline is not supported (sign-in check needs `/api/me`).
- Preview shows titles and references only (no lyrics or Bible text).
