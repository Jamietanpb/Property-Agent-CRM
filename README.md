# Agent CRM

A personal CRM for a solo property agent in Singapore, covering both sales and rentals. It is an installable web app (a PWA) that works offline. All data stays in the browser on your own device. There is no server, no account and no cloud.

Use it on your phone out in the field and on a laptop or desktop at your desk. Remember that each device keeps its own data (see [Data storage](#data-storage)).

For the full user guide, see [docs/USER-GUIDE.md](docs/USER-GUIDE.md). The storage format is described in [docs/DATA-MODEL.md](docs/DATA-MODEL.md), and the implementation spec is [docs/SPEC.md](docs/SPEC.md).

## Features

- **Listings** for sale or rent: address, unit, postal code, price (monthly rent for rentals), bedrooms, bathrooms, property type (HDB, Condo, Landed, Commercial), size, tenure, owner contact, description, and up to 8 photos. Photos are compressed on the device.
- **Listing status** (Available, Under offer, Sold, Rented) with a timestamped status history. Sold is allowed only for sale listings and Rented only for rentals.
- **Leads** with intent (Buy or Rent), budget range, minimum bedrooms, preferred property types, source, temperature (Hot, Warm or Cold), remarks, and PDPA consent (date, method and notes).
- **Duplicate warning** when a new or edited lead has the same phone number or email as an existing lead. Phone numbers are compared after normalisation, so `9123 4567` matches `+65 9123-4567`.
- **Pipeline board** with the stages New, Contacted, Viewing, Offer, Won and Lost. A lead is moved to Lost only with a reason. Some moves happen automatically: a call or WhatsApp moves a New lead to Contacted, and scheduling a viewing moves a New or Contacted lead to Viewing.
- **Matching** in both directions, lead to listings and listing to leads. It checks intent, budget (with a tolerance, 10% by default), bedrooms, property type, listing status and lead stage, and gives each match a 0–100 score with plain-English reasons.
- **Viewings** with a double-booking warning, outcomes (Done, No-show, Rescheduled, Cancelled) and post-viewing feedback. Feedback is a rating, objections and a next action. The next action becomes a follow-up automatically, and a no-show creates a follow-up for the next morning.
- **Follow-ups** with overdue and due-today tracking, Done, and Snooze.
- **Dashboard** with a one-line daily digest, today's viewings, viewings that need an outcome, follow-ups due, stale listings (no activity for 14 days) and a backup reminder.
- **One-tap contact**: Call (`tel:` link) and WhatsApp (`wa.me` link) with message templates. Templates use merge fields such as `{{lead.firstName}}` and `{{listing.price}}`. Five starter templates are included.
- **Activity timeline** on every lead and listing. Creates, edits, status and stage changes, viewings, feedback, follow-ups, calls, WhatsApps, notes, imports and photos are all logged.
- **Search, filter and sort** for leads and listings.
- **CSV import and export** for leads and listings. Duplicates are skipped on import, and errors are reported per row.
- **JSON backup and restore** of everything, in Replace or Merge mode.
- **PIN lock** with auto-lock after inactivity, and **in-app reminders** through browser notifications.
- Mobile-first layout with a bottom tab bar on phones and a side navigation from 900px wide. Dark mode follows your system setting.

## Requirements

- **Node.js 18 or newer** to run the local server (`npm run serve`). Node 22 is recommended, and it is what the unit tests target: the core code uses `globalThis.crypto`, which is not on by default in Node 18.
- **A modern browser**: current Chrome, Edge, Safari or Firefox. Installed-app notifications on iPhone need iOS 16.4 or later.
- For `npm run test:e2e`: Google Chrome installed (Playwright runs with `channel: 'chrome'`).

The app itself has no runtime dependencies and no build step. The `npm` dev dependencies (Vitest, fake-indexeddb and Playwright) are only for testing.

## Run it locally

```bash
npm install
npm run serve
```

Then open **http://localhost:5173** in your browser.

`npm run serve` runs `scripts/serve.mjs`, a small static server (Node built-ins only) that serves the `app/` folder on port 5173. To use another port, run `PORT=8080 npm run serve`. It listens on localhost only, so other devices on your network cannot reach it.

You don't strictly need Node to run the app. `app/` is plain static files, so any static web server pointed at that folder works.

## Install it on your phone (or desktop)

A browser installs a web app and runs it offline only when the app is served over **HTTPS** or from **localhost**. Your phone cannot use your computer's `localhost`, so to use the app on a phone you need to put the `app/` folder on an HTTPS web address.

**Step 1: host the `app/` folder on any static HTTPS host.** Free options include:

- **Vercel**: import the GitHub repository. The included `vercel.json` already tells Vercel to serve the `app/` folder with no build step, so the default settings work.
- **GitHub Pages**: push the repository to GitHub and publish the `app/` folder, for example with a GitHub Actions "deploy Pages" workflow whose upload path is `app`, or by copying `app/` into a `docs/` or `gh-pages` publishing source.
- **Netlify**: drag and drop the `app/` folder onto the Netlify "Deploy manually" page, or connect the repository with the publish directory set to `app`.
- **Cloudflare Pages**: create a project, upload the `app/` folder directly or connect the repository, and set the build output directory to `app` with no build command.

All the paths in the app are relative, so it works at the root of a domain and in a sub-folder (such as `https://you.github.io/crm/`).

**Step 2: open the HTTPS address on the device and install it.**

- **iPhone or iPad (Safari)**: open the address in Safari, tap the **Share** button, then **Add to Home Screen**. Open the app from the new home-screen icon. Notifications only work from the installed app, on iOS 16.4 or later.
- **Android (Chrome)**: open the address in Chrome. Tap **Install app** when Chrome offers it, or open the ⋮ menu and choose **Install app** (or **Add to Home screen**).
- **Desktop Chrome or Edge**: click the **install icon** at the right end of the address bar, or open the browser menu and choose **Install Agent CRM** (in Edge: **Apps → Install this site as an app**). On your own computer this also works with `http://localhost:5173`.

Hosting the app does **not** put any of your data online. The host only serves the app's code. Your leads and listings are still stored only in the browser of each device that uses it.

## Offline behaviour

On first load, a service worker (`app/sw.js`) caches the whole app (the HTML, CSS, JavaScript, icons and manifest). After that the app opens and works fully with no network: you can add, edit and delete anything. Only tapping **Call** or **WhatsApp** hands off to your phone or WhatsApp, and those need signal as usual.

When a new version is deployed, the app downloads it in the background. **Settings** then shows "Update available — reload". If you deploy changes, bump the `CACHE` name in `app/sw.js`. `node scripts/sw-shell.mjs --check` checks that the service worker's file list matches the files in `app/`, and `--write` regenerates the list.

## Data storage

- Everything is stored **locally in this browser on this device**, in IndexedDB (database `sg-agent-crm`). Nothing is sent anywhere.
- **Each device has its own separate data.** Your phone and your laptop do not sync. Different browsers on the same computer, or a private window, also each have their own data.
- To **move or copy data** between devices, use **Settings → Backup**. Export a JSON backup on one device and restore it on the other. CSV export and import also work for leads and listings, but they carry less information (see the user guide).
- Clearing your browser's site data, or uninstalling the app, deletes the data. The app asks the browser for persistent storage, and it shows a backup reminder on the dashboard when you have never backed up or your last backup is more than 7 days old. Keep your backups somewhere safe.

## Tests

```bash
npm test            # unit tests (Vitest + fake-indexeddb), run with TZ=Asia/Singapore
npm run test:watch  # unit tests in watch mode
npm run test:e2e    # end-to-end tests (Playwright), phone 390×844 and desktop 1280×800 projects
```

The end-to-end tests start `scripts/serve.mjs` themselves, or reuse one that is already running on port 5173. They need Google Chrome installed. If Playwright asks for it, also run `npx playwright install`.

## Project structure

```
app/                     The whole app. Deploy this folder as-is.
  index.html             App shell (top bar, nav, main area, modal/toast/lock roots)
  manifest.json          PWA manifest (name "Agent CRM", standalone, teal theme)
  sw.js                  Service worker: offline cache of the app shell, notification clicks
  css/styles.css         All styles (mobile-first, one breakpoint at 900px, dark mode)
  icons/                 SVG + PNG icons (generated by scripts/make-icons.mjs)
  js/core/               Pure logic, with no DOM access (runs in Node for unit tests)
    models.js            Enums, defaults, entity factories and validation
    db.js                IndexedDB wrapper and schema (stores and indexes)
    services.js          All writes: each write and its activity log entries go in one transaction
    backup.js            JSON backup export, validate and restore
    csv.js               CSV parse/serialise and lead/listing column mapping
    matching.js pipeline.js viewings.js followups.js activity.js query.js
    templates.js auth.js phone.js duplicates.js dates.js format.js
  js/ui/                 Browser side: routing, DOM, notifications, lock screen, photos
    app.js router.js state.js dom.js contact.js notify.js lock.js photos.js
    components/          modal, toast, form helpers, timeline
    views/               One module per screen (dashboard, leads, listings, pipeline, ...)
docs/
  SPEC.md                Implementation spec
  UI-CONTRACT.md         Contract between the UI shell and the views
  USER-GUIDE.md          How to use the app (for agents)
  DATA-MODEL.md          Stores, fields, backup and CSV formats
scripts/
  serve.mjs              Local static server for app/ on port 5173
  make-icons.mjs         Regenerates the PNG/SVG icons (npm run icons)
  sw-shell.mjs           Checks/regenerates the service worker's cached file list
tests/unit/              Vitest unit tests
tests/e2e/               Playwright end-to-end tests
```

## Limitations

- **No cloud sync.** Each device and browser has its own data. Use backup export and import to move data, and keep regular backups, because clearing browser data deletes everything.
- **Notifications fire only while the app is open, or when you launch it.** There is no push server, so the app cannot wake itself up while it is closed. While open, it checks for reminders every 60 seconds and whenever you return to it. The dashboard digest is the main way to see what's due. Notifications must be switched on in Settings, and the browser must allow them.
- **The PIN is a privacy lock, not encryption.** It hides the app's screens from someone picking up your device. The data in the browser is not encrypted, so anyone with access to your browser profile or its developer tools can read it. If you forget the PIN, the only way back in is to erase all data in this browser.
- No commission tracking, reports, calendar sync, document storage or multi-user/team features.
- Currency is SGD only. Rental prices and budgets are monthly.
