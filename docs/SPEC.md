# Agent CRM — Implementation Spec (v1)

Personal CRM for one solo real estate agent in Singapore (sales + rentals). Installable, offline-first PWA. All data local (IndexedDB). No backend.

This spec is the single source of truth. Several agents code in parallel against it: **names, signatures, return shapes, store names, field names, routes and `data-testid`s are binding.** If something is unspecified, choose the simplest option that does not change any public contract, and note it in a code comment `// SPEC-GAP:`.

---

## 1. Overview

### 1.1 Users and platforms
- One user: a solo SG property agent. Uses a phone (primary, in the field), plus a desktop or laptop browser.
- Runs in modern Chrome/Edge/Safari (iOS 16.4+ for installed PWA notifications), and is installable as a PWA. Mobile-first layout. Desktop layout at `>= 900px` wide.
- Fully offline after first load. All data stays in the browser's IndexedDB on that device. There is no sync between devices. JSON backup/restore and CSV move data between devices.
- Currency: SGD only. Dates are stored as ISO 8601 strings (`new Date().toISOString()`, UTC). They are shown and compared in the device's local timezone.

### 1.2 Goals
Track listings and leads, schedule viewings, capture feedback, and never miss a follow-up. Match leads to listings. Contact leads in one tap (call or WhatsApp with templates).

### 1.3 Non-goals (out of scope)
Commission, reports and analytics, calendar sync, document storage, multi-agent or teams, server sync, cloud accounts, encryption at rest, push notifications while the app is closed.

### 1.4 Honest platform limits (show these in the UI where relevant)
- **Notifications**: without a push server, a PWA cannot reliably fire notifications while it is closed. Reminders fire only while the app is open (checked every 60 s) and when it is launched. The dashboard digest is the primary channel. The Settings screen says exactly this.
- **PIN lock** is a privacy screen. It does not encrypt data. Anyone with access to the browser's dev tools or profile can read IndexedDB. Settings says this.
- Browser storage can be evicted. The app calls `navigator.storage.persist()` on first launch and reminds the agent to back up (§3.12).

---

## 2. Tech stack and layout

- Vanilla JavaScript ES modules, no framework, no bundler, no build step. Use relative import paths with the `.js` extension.
- Hand-written CSS in a single `app/css/styles.css`.
- `app/js/core/**` is **pure**: no `window`, `document` or `localStorage`. It may use `globalThis.crypto` and `globalThis.indexedDB` (the DB is injected). It must run in Node 22 under Vitest.
- `app/js/ui/**` handles the DOM, routing and browser APIs. It may import from core. Core never imports from ui.
- Unit tests: Vitest + fake-indexeddb. E2E: Playwright with installed Chrome (`channel: 'chrome'`).

### 2.1 File and folder layout
```
/home/user/crm/
  package.json            playwright.config.js     vitest.config.js
  docs/SPEC.md
  scripts/serve.mjs        scripts/make-icons.mjs
  app/
    index.html  manifest.json  sw.js
    css/styles.css
    icons/icon.svg  icon-192.png  icon-512.png  maskable-512.png
    js/
      core/  dates.js format.js models.js phone.js duplicates.js matching.js pipeline.js
             viewings.js followups.js activity.js query.js csv.js templates.js auth.js
             db.js services.js backup.js
      ui/    app.js router.js state.js dom.js notify.js photos.js contact.js lock.js
             components/modal.js components/toast.js components/form.js components/timeline.js
             views/dashboard.js views/listings.js views/listing-detail.js views/listing-form.js
                   views/leads.js views/lead-detail.js views/lead-form.js views/pipeline.js
                   views/viewings.js views/viewing-form.js views/viewing-detail.js
                   views/templates.js views/settings.js views/more.js
  tests/unit/*.test.js
  tests/e2e/*.spec.js  tests/e2e/helpers.js
```

### 2.2 package.json
```json
{
  "name": "sg-agent-crm", "private": true, "type": "module",
  "scripts": {
    "serve": "node scripts/serve.mjs",
    "test": "TZ=Asia/Singapore vitest run",
    "test:watch": "TZ=Asia/Singapore vitest",
    "test:e2e": "playwright test",
    "icons": "node scripts/make-icons.mjs"
  },
  "devDependencies": { "vitest": "^2", "fake-indexeddb": "^6", "@playwright/test": "^1.48" }
}
```
- `vitest.config.js`: `test: { environment: 'node', include: ['tests/unit/**/*.test.js'] }`.
- `playwright.config.js`: `testDir: 'tests/e2e'`, `webServer: { command: 'node scripts/serve.mjs', port: 5173, reuseExistingServer: true }`, `use: { baseURL: 'http://localhost:5173', channel: 'chrome', timezoneId: 'Asia/Singapore', locale: 'en-SG' }`, projects:
  - `phone`: `viewport {390, 844}`, `isMobile: true`, `hasTouch: true`, `deviceScaleFactor: 3`.
  - `desktop`: `viewport {1280, 800}`.
  - `launchOptions.executablePath` is NOT set. `channel: 'chrome'` resolves `/usr/bin/google-chrome`.

### 2.3 scripts/serve.mjs
Uses only Node's `http`, `fs` and `path`. It serves `app/` on `process.env.PORT || 5173` and binds to `127.0.0.1` and `localhost`.
- `/` serves `index.html`.
- MIME types: `.html text/html`, `.js text/javascript`, `.css text/css`, `.json application/json`, `.webmanifest application/manifest+json`, `.svg image/svg+xml`, `.png image/png`, `.ico image/x-icon`.
- Sends the header `Cache-Control: no-cache`.
- Rejects path traversal with 403 and returns 404 for missing files.
- Logs `Serving app/ at http://localhost:5173`.

### 2.4 scripts/make-icons.mjs
Uses no dependencies. It writes valid PNGs with `zlib.deflateSync` and a hand-rolled PNG encoder: a teal `#0f766e` background with a white house glyph made of simple polygons. The maskable icon keeps the glyph inside the central 80% safe zone. The generated PNGs are committed.

---

## 3. Business rules

### 3.1 Enums (exported from `models.js`)
```
LISTING_TYPES   = ['Sale','Rent']
PROPERTY_TYPES  = ['HDB','Condo','Landed','Commercial']
TENURES         = ['Freehold','99-year','999-year','NA']
LISTING_STATUSES= ['Available','Under offer','Sold','Rented']
LEAD_INTENTS    = ['Buy','Rent']
LEAD_SOURCES    = ['Referral','PropertyGuru','99.co','EdgeProp','Facebook','Instagram','TikTok','Walk-in','Signboard','Cold call','Door Knock Lead','Website','Other']
TEMPERATURES    = ['Hot','Warm','Cold']
STAGES          = ['New','Contacted','Viewing','Offer','Won','Lost']
LOST_REASONS    = ['Budget mismatch','Bought/rented elsewhere','Not responsive','Changed plans','Financing issue','Other']  // presets; free text allowed
CONSENT_METHODS = ['Verbal','WhatsApp','Email','Written form','Other']
VIEWING_OUTCOMES= ['Scheduled','Done','No-show','Rescheduled','Cancelled']
FOLLOWUP_STATUSES=['open','done']
FOLLOWUP_SOURCES= ['manual','feedback','no-show']
ACTIVITY_TYPES  = ['create','edit','status','stage','viewing','viewing_outcome','feedback',
                   'followup','followup_done','call','whatsapp','note','import','photo']
```
`INTENT_TO_LISTING_TYPE = { Buy: 'Sale', Rent: 'Rent' }`.

### 3.2 Listing status and history
- A new listing gets `status: 'Available'` (or the input status) and `statusHistory: [{status, at: now}]`.
- Changing status appends `{status, at}` and logs an activity `type:'status'` with the summary `Status: Available → Under offer`.
- `Sold` is valid only for `listingType 'Sale'`. `Rented` is valid only for `'Rent'`. Otherwise validation fails with `errors.status`.
- Any other transition is allowed, including back to Available.

### 3.3 Matching (`matching.js`)
A lead and a listing **match** only if every hard filter passes:
1. Lead is active: `stage` is not `Won` or `Lost`.
2. Listing `status` is `Available` or `Under offer`.
3. Intent fit: `INTENT_TO_LISTING_TYPE[lead.intent] === listing.listingType`. For Rent, prices and budgets are **monthly rent**.
4. Budget fit, where `tol = tolerancePct/100` (default `settings.matchTolerancePct = 10`):
   - If `budgetMax` is set: `listing.price <= budgetMax * (1 + tol)`.
   - If `budgetMin` is set: `listing.price >= budgetMin`.
   - If neither is set, budget passes.
5. Bedrooms: if `lead.minBedrooms` is set (a number), then `listing.bedrooms >= lead.minBedrooms`.
6. Property type: if `lead.propertyTypes` is non-empty, `listing.propertyType` must be in it. A listing with no propertyType fails this filter.

**Score** (0–100, integer), computed only when all hard filters pass:
| Component | Points |
|---|---|
| Price within `[budgetMin, budgetMax]` with no tolerance used | 40 |
| Price above budgetMax but within tolerance | 20 |
| No budget set on lead | 10 |
| `minBedrooms` unset | 10 |
| `bedrooms === minBedrooms` or `minBedrooms + 1` | 30 |
| `bedrooms >= minBedrooms + 2` | 20 |
| Lead has propertyTypes and listing matches | 15 |
| Lead has no propertyType preference | 5 |
| Listing status Available | 10 (Under offer: 0) |
| Lead temperature Hot / Warm / Cold | 5 / 3 / 0 |

Example `reasons` strings, in this order, which tests assert on: `'Within budget'` | `'Over budget by 4% (within 10% tolerance)'` | `'No budget set'`; `'3 bedrooms (wants 3+)'` | `'Bedrooms: no minimum'`; `'Condo matches preference'` | `'Any property type'`; `'Under offer'` (warning, see below).
- Over-budget percent = `Math.round((price/budgetMax - 1)*100)`; tolerance shown as `tolerancePct`.
- `warnings` holds the strings `'Under offer'` and `'Over budget'` when they apply.
- `failures` (when not a match) uses one string per failed filter: `'Lead is Won/Lost'`, `'Listing not available'`, `'Intent mismatch (Buy vs Rent)'`, `'Over budget'`, `'Under minimum budget'`, `'Not enough bedrooms'`, `'Property type not preferred'`.
- Sort: score descending. Ties go by listing price ascending (for a lead's matches) or lead `updatedAt` descending (for a listing's matches).

### 3.4 Pipeline (`pipeline.js`)
- Stages in board order: `New → Contacted → Viewing → Offer → Won | Lost`.
- **Manual moves**: any stage can move to any other stage. Moving to `Lost` **requires** a non-empty trimmed `lostReason`, otherwise a ValidationError `{lostReason:'Lost reason is required'}`. Moving out of `Lost` clears `lostReason` to `null`. Every move appends `{stage, at, reason?}` to `stageHistory`, sets `stageChangedAt`, and logs an activity `type:'stage'` with the summary `Stage: New → Contacted` (plus ` — <reason>` for Lost).
- Moving to the current stage is a no-op and logs nothing.
- **Auto moves** apply only forward, from the listed source stages, and log a `stage` activity with `meta.auto = true`:
  | Event | From | To |
  |---|---|---|
  | `contacted`: a call or whatsapp interaction is logged | New | Contacted |
  | `viewing_scheduled` | New, Contacted | Viewing |
  - No other auto moves. Offer, Won and Lost are always manual.

### 3.5 Viewings (`viewings.js`)
- A viewing has `startAt` (ISO), `durationMin` (default `settings.defaultViewingMinutes = 30`) and the derived `endAt = startAt + durationMin`.
- **Double booking**: candidate `c` conflicts with existing viewing `v` when `v.id !== c.id`, `v.outcome === 'Scheduled'` and `c.start < v.end && v.start < c.end`. Touching edges (end == start) are not a conflict. This applies across all listings and leads, because the agent can be in only one place.
- A conflict is a **warning**, not a block. The UI shows the conflicting viewings (`data-testid="conflict-warning"`) with buttons "Change time" and "Save anyway" (`btn-save-anyway`). The service returns conflicts unless `force: true`.
- Outcomes: new viewings are `Scheduled`. Allowed transitions out of `Scheduled`:
  - `Done`. The UI then opens the feedback form.
  - `No-show`. This auto-creates an open follow-up `source:'no-show'` with the title `Follow up no-show: <listing address>` due on `startOfDay(now) + 1 day` at 09:00 local.
  - `Rescheduled`. Requires `newStartAt`. The old viewing becomes `Rescheduled` with `rescheduledToId`, and a new `Scheduled` viewing is created with the same lead, listing and duration and `rescheduledFromId`. The conflict check runs on the new one (same force semantics).
  - `Cancelled`.
  - Changing a non-Scheduled outcome is allowed only `Done ↔ No-show`, to correct mistakes. Other changes throw a ValidationError.
- **Needs outcome**: `outcome === 'Scheduled'` and `endAt < now`. Shown on the dashboard.
- Scheduling logs `viewing` activities (leadId + listingId), with the summary `Viewing scheduled: <address> on <formatDateTime>`. Outcomes log `viewing_outcome`.

### 3.6 Post-viewing feedback
- Fields: `rating` (integer 1–5, required), `objections` (string, optional), `nextAction` (string, required, trimmed non-empty), `nextActionDueAt` (ISO, required), `notes` (optional).
- Can be recorded on a viewing whose outcome is `Scheduled` (which auto-sets it to `Done`) or `Done`. It cannot be recorded on any other outcome.
- Recording feedback stores `viewing.feedback = {...fields, recordedAt}`, creates a follow-up `{title: nextAction, dueAt: nextActionDueAt, leadId, listingId, viewingId, source:'feedback'}`, sets `viewing.followupId`, and logs a `feedback` activity with the summary `Feedback ★4: <nextAction> (due <formatDate>)` and `meta: {rating, objections}`.
- Re-recording feedback replaces `viewing.feedback` and **updates** the linked open follow-up (title and due date) instead of creating a second one.

### 3.7 Follow-ups (`followups.js`)
- Due logic is **date-based in local time** (`today = startOfDay(now)`):
  - **Overdue**: `status 'open'` and `dueAt < startOfDay(now)`.
  - **Due today**: `status 'open'` and `startOfDay(now) <= dueAt <= endOfDay(now)`.
  - **Upcoming**: open and `dueAt > endOfDay(now)`.
- Completing a follow-up sets `status 'done'` and `doneAt`, and logs `followup_done`. Snoozing changes `dueAt` and logs `followup` with the summary `Follow-up moved to <date>`.
- The form takes a date input plus an optional time. The time defaults to `09:00` local.

### 3.8 Activities and the 14-day rule (`activity.js`)
- Every write path in `services.js` logs an activity in the **same IndexedDB transaction**: create, edit (with a changed-fields summary), listing status, lead stage, viewing scheduled or outcome, feedback, follow-up created or done, call, whatsapp, note, CSV import (one `import` activity per imported record), photo add or remove (`photo`).
- An activity carries `leadId` and/or `listingId` (and `viewingId`). It appears on the timeline of each linked entity.
- When an activity references a listing, `listing.lastActivityAt = activity.at`. When it references a lead, `lead.lastActivityAt = activity.at`. Both are updated in the same transaction.
- **Stale listing (14-day rule)**: `status ∈ {Available, Under offer}` and `(lastActivityAt ?? createdAt) < now - staleDays*24h` (`settings.staleDays`, default 14). Sorted oldest first. Shows days since last activity.
- Timeline order: `at` descending.

### 3.9 Phone and email normalisation and duplicates (`phone.js`, `duplicates.js`)
`normalizePhone(raw)` returns an E.164 string or `null`:
1. Trim. If it is empty, return null.
2. `hasPlus = raw starts with '+' or '00'`. `digits = raw.replace(/\D/g,'')`. If it starts with `00`, strip that `00`.
3. If `digits` has 8 digits and its first digit is in `[3,6,8,9]`, return `'+65' + digits`.
4. If `digits` has 10 digits, starts with `65` and digit 3 is in `[3,6,8,9]`, return `'+' + digits`.
5. If `hasPlus` and the length is 8–15, return `'+' + digits` (foreign).
6. Otherwise return null (invalid).
- `normalizeEmail(raw)` trims and lowercases. If it fails `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` it returns null.
- **Duplicate**: there is an existing lead with equal non-null `phoneNorm` or equal non-null `emailNorm`. Lead `name` is never used.
- On create (form): if duplicates exist, `createLead` returns them unsaved. The UI shows `dup-warning`, listing each duplicate with "Open" and "Save anyway". "Save anyway" re-calls with `allowDuplicate:true`.
- On edit: duplicates are checked excluding the lead itself. The same warning flow applies.
- On CSV import: a duplicate against an existing lead **or an earlier row in the same file** is skipped by default and reported (`skipped[]`, reason `Duplicate of <name> (phone)`). The option `skipDuplicates:false` imports them anyway.

### 3.10 Templates (`templates.js`)
- Placeholder syntax: `{{ path }}`, with whitespace inside the braces allowed. Supported paths:
  `lead.name, lead.firstName, lead.phone, lead.email, lead.budget, listing.address, listing.price, listing.bedrooms, listing.type, listing.propertyType, listing.size, viewing.time, viewing.date, agent.name, agent.phone`.
- Formatting:
  - `listing.price`: `formatPrice(listing)` gives `S$1,250,000` for Sale and `S$3,500/mo` for Rent.
  - `viewing.time`: `formatDateTime(startAt)` gives `Sat, 14 Dec 2026, 3:00 pm`. `viewing.date`: `formatDate`.
  - `lead.firstName`: the first whitespace token of the name.
  - `lead.budget`: `formatBudget(lead)`.
  - `listing.size`: `1,200 sqft`.
- An unknown path, or a missing value, renders as `''` and its path is added to `missing` (deduped, in order of appearance).
- Seeded default templates (created once if the store is empty): "Intro", "Viewing confirmation", "Viewing reminder", "Post-viewing follow-up", "New listing match". The body text is in §4.12.
- Use: from a lead, listing or viewing, "WhatsApp" opens a template picker (modal) with a "Blank message" option. It shows a merged preview (editable textarea) and lists missing fields. "Send" opens `waLink(lead.phone, text)` in a new tab or window and logs a `whatsapp` activity with `meta.templateId`.

### 3.11 Dashboard and digest (`followups.js`)
The dashboard sections, in order:
1. **Digest card** (`dash-digest`), a one-line summary: `2 viewings today · 3 follow-ups due (1 overdue) · 1 stale listing`.
2. **Today's viewings** (`dash-today-viewings`): viewings whose `startAt` falls on the local today, any outcome except Rescheduled/Cancelled, sorted by time. Each row shows the time, lead name, address, outcome chip, call and WhatsApp buttons, and "Record outcome" if it is still Scheduled.
3. **Needs outcome** (`dash-pending-outcomes`): past Scheduled viewings (any day).
4. **Follow-ups due** (`dash-followups`): overdue first (red "Overdue · 3d" badge, class `is-overdue`), then due today. Each row has "Done", "Snooze" (+1 day, +3 days, pick date), call and WhatsApp buttons.
5. **Stale listings** (`dash-stale-listings`): §3.8.
6. **Backup reminder** (`dash-backup-reminder`), shown when the backup is due (§3.12).

Each empty section shows a short empty state.

**Reminders** (`computeDueReminders`) return items that have not yet been notified:
- `viewing:<id>`: a Scheduled viewing with `startAt - viewingReminderMinutes <= now < startAt`. Title `Viewing at 3:00 pm`, body `<lead> · <address>`.
- `followups:<YYYY-MM-DD>`: once per day, if any follow-ups are overdue or due today. Title `3 follow-ups due`, body: the first 3 titles.
- `digest:<YYYY-MM-DD>`: once per day on first open (or the first check) of that day. Title `Today: …`, body is the digest line.
- Delivered keys are appended to `settings.notifiedKeys`, keeping only the last 200.

### 3.12 Backup
- A full JSON export of every store (§4.14). Export sets `settings.lastBackupAt`.
- **Backup due**: `lastBackupAt` is null and at least one lead or listing exists, or `now - lastBackupAt >= backupReminderDays` (default 7) days.
- Restore runs in `replace` mode by default (clears every store, then writes). `merge` mode upserts by id. Restore never overwrites the current `pinHash/pinSalt/pinIterations/notifiedKeys`. The UI requires confirmation before restoring.

### 3.13 Auth and privacy (`auth.js`, `ui/lock.js`)
- The PIN is 4–8 digits. Storage: `settings.pinSalt` (16 random bytes, hex), `settings.pinIterations` (1000), and `settings.pinHash`.
- Hashing: `h0 = SHA-256(utf8(saltHex + ':' + pin))`, then `h(i+1) = SHA-256(h(i) bytes)` for `iterations-1` more rounds. The result is lowercase hex, compared in constant time.
- If a PIN is set, the lock screen shows on every cold launch, and after `autoLockMinutes` (default 5, options 1/5/15/30) with no pointer or keyboard input, and when the page becomes visible after being hidden for longer than that. While locked, `#app` is emptied, which hides all data in the DOM.
- After 5 wrong PINs in a row, input is disabled for 30 s. "Forgot PIN" offers "Erase all data", which wipes the whole DB and requires typing `DELETE`.
- Change or remove PIN requires the current PIN.
- **PDPA**: leads have `consentGiven` (bool), `consentDate` (ISO date, required when given), `consentMethod` (enum, required when given) and `consentNotes`. The lead list can filter "No consent".
- **Delete lead fully**: removes the lead plus every viewing, follow-up and activity with that `leadId`, in one transaction. It logs nothing, because no trace of the lead may remain. Confirmation requires typing the lead's name or `DELETE`.

---

## 4. Data model (IndexedDB)

DB name `sg-agent-crm`, version `1`. Every entity has `id` (string from `uid()`), plus `createdAt` and `updatedAt` as ISO strings. A field marked "opt" may be `null`. Store `null` for unset fields, never `undefined` or `''` (empty strings are converted to null by the factories). Numbers are JS numbers, never strings.

### 4.1 `listings` — keyPath `id`
Indexes: `status`, `listingType`, `updatedAt`, `lastActivityAt`.
| field | type | req | notes |
|---|---|---|---|
| address | string | ✓ | e.g. "123 Tampines St 11" |
| unit | string | opt | "#08-123" |
| postalCode | string | opt | 6 digits if set |
| listingType | 'Sale'\|'Rent' | ✓ | |
| price | number | ✓ | > 0. SGD total for Sale, monthly for Rent |
| bedrooms | integer | ✓ | 0–20 (0 = studio) |
| bathrooms | integer | opt | |
| propertyType | enum PROPERTY_TYPES | opt | |
| sizeSqft | number | opt | > 0 |
| tenure | enum TENURES | opt | |
| ownerName | string | opt | |
| ownerPhone | string | opt | as entered |
| ownerPhoneNorm | string | opt | derived by normalizePhone |
| status | enum LISTING_STATUSES | ✓ | default 'Available' |
| statusHistory | `{status, at}[]` | ✓ | ≥1 entry |
| photos | `{id, dataUrl, w, h, bytes}[]` | ✓ | default []. Max 8. JPEG data URLs |
| description | string | opt | |
| lastActivityAt | ISO | ✓ | set to createdAt on create |

### 4.2 `leads` — keyPath `id`
Indexes: `stage`, `intent`, `phoneNorm`, `emailNorm`, `updatedAt`.
| field | type | req | notes |
|---|---|---|---|
| name | string | ✓ | trimmed, non-empty |
| phone | string | opt | as entered. If set, it must normalise |
| phoneNorm | string | opt | E.164 |
| email | string | opt | if set, must be valid |
| emailNorm | string | opt | |
| source | enum LEAD_SOURCES | opt | |
| intent | 'Buy'\|'Rent' | ✓ | default 'Buy' |
| budgetMin | number | opt | ≥ 0. Rent = monthly |
| budgetMax | number | opt | ≥ budgetMin if both are set |
| minBedrooms | integer | opt | 0–20 |
| propertyTypes | PROPERTY_TYPES[] | ✓ | default [] (= any) |
| temperature | enum TEMPERATURES | ✓ | default 'Warm' |
| stage | enum STAGES | ✓ | default 'New' |
| stageHistory | `{stage, at, reason}[]` | ✓ | ≥1 entry |
| stageChangedAt | ISO | ✓ | |
| lostReason | string | opt | required iff stage = Lost |
| remarks | string | opt | |
| consentGiven | boolean | ✓ | default false |
| consentDate | 'YYYY-MM-DD' | opt | required if consentGiven |
| consentMethod | enum CONSENT_METHODS | opt | required if consentGiven |
| consentNotes | string | opt | |
| lastActivityAt | ISO | ✓ | |

### 4.3 `viewings` — keyPath `id`
Indexes: `leadId`, `listingId`, `startAt`, `outcome`.
| field | type | req | notes |
|---|---|---|---|
| leadId | string | ✓ | |
| listingId | string | ✓ | |
| startAt | ISO | ✓ | |
| durationMin | integer | ✓ | 5–480, default 30 |
| endAt | ISO | ✓ | derived |
| outcome | enum VIEWING_OUTCOMES | ✓ | default 'Scheduled' |
| outcomeAt | ISO | opt | |
| notes | string | opt | |
| feedback | `{rating, objections, nextAction, nextActionDueAt, notes, recordedAt}` | opt | |
| followupId | string | opt | |
| rescheduledFromId / rescheduledToId | string | opt | |

### 4.4 `followups` — keyPath `id`
Indexes: `leadId`, `listingId`, `dueAt`, `status`.
| field | type | req | notes |
|---|---|---|---|
| title | string | ✓ | |
| dueAt | ISO | ✓ | |
| status | 'open'\|'done' | ✓ | default 'open' |
| doneAt | ISO | opt | |
| leadId | string | opt | at least one of leadId and listingId is required |
| listingId | string | opt | |
| viewingId | string | opt | |
| source | enum FOLLOWUP_SOURCES | ✓ | default 'manual' |
| notes | string | opt | |

### 4.5 `activities` — keyPath `id`
Indexes: `leadId`, `listingId`, `at`. Null keys are simply not indexed.
| field | type | req | notes |
|---|---|---|---|
| at | ISO | ✓ | |
| type | enum ACTIVITY_TYPES | ✓ | |
| leadId / listingId / viewingId | string | opt | at least one of leadId and listingId |
| summary | string | ✓ | human-readable, shown on the timeline |
| meta | object | ✓ | default {}. e.g. `{changes:[{field,from,to}]}`, `{auto:true}`, `{templateId}` |

Activities have no `updatedAt`. Their `createdAt` equals `at`.

### 4.6 `templates` — keyPath `id`
Index `name`. Fields: `name` (string ✓), `body` (string ✓), `isDefault` (bool, default false).

### 4.7 `settings` — keyPath `key`
Records `{key, value}`. `DEFAULT_SETTINGS` (in models.js):
```js
{ agentName: '', agentPhone: '', matchTolerancePct: 10, defaultViewingMinutes: 30, staleDays: 14,
  viewingReminderMinutes: 60, autoLockMinutes: 5, notificationsEnabled: false, backupReminderDays: 7,
  lastBackupAt: null, notifiedKeys: [], pinHash: null, pinSalt: null, pinIterations: 1000,
  templatesSeeded: false, schemaVersion: 1 }
```

### 4.8 Upgrade
`onupgradeneeded` creates every store and index from the `SCHEMA` constant in db.js. Future versions add migrations keyed by `oldVersion`.

---

## 5. Core module APIs (binding)

Conventions:
- `now` parameters accept `Date | string | number`, default `new Date()`.
- Pure functions never mutate their inputs. They return new objects.
- Validation failures throw `ValidationError` (from models.js) with `.errors: {[field]: message}`.
- Every exported function is named exactly as below.

### 5.1 `dates.js`
```js
toDate(x) -> Date                      // Date|ISO|ms; throws on invalid
toISO(x) -> string
startOfDay(x) -> Date ; endOfDay(x) -> Date   // local; end = 23:59:59.999
addMinutes(x, n) -> Date ; addDays(x, n) -> Date
isSameLocalDay(a, b) -> boolean
daysBetween(a, b) -> integer           // floor((startOfDay(b)-startOfDay(a))/day); DST-safe via rounding
localDateKey(x) -> 'YYYY-MM-DD'        // local
fromDateTimeInputs(dateStr 'YYYY-MM-DD', timeStr 'HH:MM' = '09:00') -> ISO
toDateInputValue(x) -> 'YYYY-MM-DD' ; toTimeInputValue(x) -> 'HH:MM'
formatDate(x) -> 'Sat, 14 Dec 2026'    // manual formatting, English short names, no Intl
formatShortDate(x) -> '14 Dec'
formatTime(x) -> '3:00 pm'             // 12h, lowercase am/pm; '12:00 pm' noon, '12:05 am'
formatDateTime(x) -> 'Sat, 14 Dec 2026, 3:00 pm'
formatRelative(x, now) -> 'today' | 'tomorrow' | 'yesterday' | 'in 3d' | '3d ago'   // day granularity
```

### 5.2 `format.js`
```js
formatSGD(n) -> 'S$1,250,000'          // rounds to integer, manual grouping; null -> '—'
formatPrice(listing) -> 'S$1,250,000' | 'S$3,500/mo'
formatBudget(lead) -> 'S$800,000 – S$1,000,000' | 'Up to S$1,000,000' | 'From S$800,000' | 'No budget' (append '/mo' to each amount if intent Rent)
formatBedrooms(n) -> 'Studio' | '1 bed' | '3 beds'
formatSqft(n) -> '1,200 sqft'
parseMoney(str) -> number|null          // strips 'S$', '$', ',', spaces; '1.2m'/'1.2M' -> 1200000, '3.5k' -> 3500; invalid -> null
```

### 5.3 `models.js`
```js
// enums from §3.1, DEFAULT_SETTINGS from §4.7, INTENT_TO_LISTING_TYPE
class ValidationError extends Error { constructor(errors: object, message?) }  // .name='ValidationError'
uid() -> string                          // crypto.randomUUID()
createListing(input, now) -> listing     // applies defaults, coerces numbers (parseMoney for price), derives ownerPhoneNorm,
                                         // statusHistory, timestamps, lastActivityAt=createdAt; throws ValidationError
validateListing(listing) -> {ok, errors}
updateListingFields(listing, patch, now) -> listing  // ignores id/createdAt/status/statusHistory/photos; re-derives; validates; updatedAt=now
createLead(input, now) -> lead            // defaults, normalises phone/email, stage 'New', stageHistory [{stage:'New',at,reason:null}]
validateLead(lead) -> {ok, errors}
updateLeadFields(lead, patch, now) -> lead     // ignores id/createdAt/stage/stageHistory/lostReason
createViewing(input, now, settings?) -> viewing  // durationMin default settings.defaultViewingMinutes ?? 30; endAt derived
validateViewing(v) -> {ok, errors}
createFollowup(input, now) -> followup ; validateFollowup(f) -> {ok, errors}
createTemplate(input, now) -> template ; validateTemplate(t) -> {ok, errors}
diffFields(before, after, fields: string[]) -> [{field, from, to}]   // shallow; arrays compared by JSON
LISTING_EDITABLE_FIELDS, LEAD_EDITABLE_FIELDS  // string[] used for diffs and forms
```
Error messages are short English, e.g. `{name:'Name is required', phone:'Invalid phone number', budgetMax:'Max budget must be ≥ min budget'}`.

### 5.4 `phone.js`
```js
normalizePhone(raw) -> string|null       // §3.9
isSgNumber(e164) -> boolean              // starts with '+65' and has 8 national digits
formatPhone(raw) -> string               // '+65 9123 4567' for SG, '+447700900123' for others, raw if invalid
telLink(raw) -> string|null              // 'tel:+6591234567'
waLink(raw, text?) -> string|null        // 'https://wa.me/6591234567' + ('?text=' + encodeURIComponent(text) if text)
```

### 5.5 `duplicates.js`
```js
normalizeEmail(raw) -> string|null
findDuplicateLeads(candidate: {phone?, email?, phoneNorm?, emailNorm?, id?}, leads) -> [{lead, matchedOn: ('phone'|'email')[]}]
    // excludes lead with candidate.id; uses normalised values (computes them if absent)
dedupeRows(candidates[], existingLeads) -> { unique: candidates[], duplicates: [{index, candidate, duplicateOf: lead|candidate, matchedOn}] }
    // checks against existing and earlier unique candidates in order
```

### 5.6 `matching.js`
```js
evaluateMatch(lead, listing, {tolerancePct = 10} = {}) -> { ok, score, reasons: string[], warnings: string[], failures: string[] }
    // score = 0 when !ok
matchListingsForLead(lead, listings, opts) -> [{ listing, score, reasons, warnings }]   // only ok; sorted §3.3
matchLeadsForListing(listing, leads, opts) -> [{ lead, score, reasons, warnings }]
```

### 5.7 `pipeline.js`
```js
STAGE_ORDER  // = STAGES
isActiveLead(lead) -> boolean
validateStageMove(lead, toStage, {lostReason} = {}) -> {ok, errors}
moveStage(lead, toStage, {lostReason, now, auto = false} = {}) -> { lead, changed: boolean, summary: string|null }
    // throws ValidationError; summary e.g. 'Stage: Viewing → Lost — Budget mismatch'
autoStageFor(lead, event: 'contacted'|'viewing_scheduled') -> stage|null   // §3.4
groupByStage(leads) -> { New: lead[], Contacted: [], Viewing: [], Offer: [], Won: [], Lost: [] }
    // each sorted temperature Hot>Warm>Cold, then updatedAt desc
```

### 5.8 `viewings.js`
```js
viewingWindow(v) -> { start: number(ms), end: number(ms) }   // uses endAt if present else startAt+durationMin
overlaps(a, b) -> boolean
findConflicts(candidate, viewings) -> viewing[]              // §3.5, sorted by startAt
applyOutcome(viewing, outcome, { now, newStartAt } = {}) -> { viewing, newViewing: viewing|null }
    // validates transitions §3.5; newViewing created via createViewing for Rescheduled
applyFeedback(viewing, feedback, now) -> viewing             // validates §3.6, sets outcome Done if Scheduled
validateFeedback(feedback) -> {ok, errors}
needsOutcome(viewing, now) -> boolean
viewingsOnDay(viewings, day) -> viewing[]                    // excludes Rescheduled/Cancelled; sorted by startAt
upcomingViewings(viewings, now) -> viewing[]                 // Scheduled, startAt >= now, ascending
```

### 5.9 `followups.js`
```js
isOverdue(f, now) -> boolean ; isDueToday(f, now) -> boolean
followupsDue(followups, now) -> { overdue: f[] (dueAt asc), today: f[] (dueAt asc) }
followupFromFeedback(viewing, feedback, now) -> followup     // via createFollowup, source 'feedback'
followupForNoShow(viewing, listing, now) -> followup
staleListings(listings, now, staleDays = 14) -> [{ listing, daysSince: integer }]   // oldest first
isBackupDue(settings, counts: {leads, listings}, now) -> { due: boolean, daysSince: integer|null }
buildDashboard({ leads, listings, viewings, followups, settings }, now) -> {
  todayViewings:   [{ viewing, lead, listing }],
  pendingOutcomes: [{ viewing, lead, listing }],
  overdue:         [{ followup, lead, listing, daysOverdue }],
  dueToday:        [{ followup, lead, listing }],
  stale:           [{ listing, daysSince }],
  backup:          { due, daysSince },
  digest:          { line: string, counts: { viewingsToday, overdue, dueToday, stale, pendingOutcomes } }
}   // lead/listing are null if not found (deleted)
digestLine(counts) -> string        // §3.11 format; pluralises; omits zero parts; all zero -> 'All clear today'
computeDueReminders({ viewings, followups, leads, listings, settings }, now) -> [{ key, title, body, tag }]
    // excludes keys already in settings.notifiedKeys
```

### 5.10 `activity.js`
```js
makeActivity({ type, leadId = null, listingId = null, viewingId = null, summary, meta = {} }, now) -> activity  // validates type/linkage
summarizeChanges(changes: [{field, from, to}]) -> string   // 'Edited: price S$1,200,000 → S$1,150,000; bedrooms 3 → 4' (money fields formatted; max 3 then '+N more')
sortTimeline(activities) -> activities                     // at desc, then id
ACTIVITY_LABELS: { [type]: string }                         // e.g. call:'Call', whatsapp:'WhatsApp'
ACTIVITY_ICONS: { [type]: string }                          // single emoji/char used in timeline
```

### 5.11 `query.js` (search, filter, sort; pure)
```js
filterListings(listings, { q, status, listingType, propertyType, minBeds, minPrice, maxPrice, stale, now, staleDays } = {}) -> listing[]
    // q: case-insensitive substring over address, unit, postalCode, ownerName, description; status may be 'active' (Available+Under offer) or a value
sortListings(listings, sort = 'updated') -> listing[]   // 'updated'|'price-asc'|'price-desc'|'bedrooms'|'activity' (lastActivityAt asc)|'created'
filterLeads(leads, { q, stage, intent, temperature, source, noConsent, active } = {}) -> lead[]
    // q over name, phone, phoneNorm, email, remarks; digits in q also match phoneNorm digits
sortLeads(leads, sort = 'updated') -> lead[]            // 'updated'|'name'|'temperature'|'budget-desc'|'created'|'activity'
```

### 5.12 `csv.js`
```js
parseCSV(text) -> string[][]       // RFC 4180: quoted fields, "" escapes, commas/newlines in quotes, CRLF/LF/CR, strips BOM, ignores trailing empty line
toCSV(rows: any[][]) -> string     // quotes fields containing , " \r \n or leading/trailing space; null/undefined -> ''; prefixes "'" to cells starting with = or @; CRLF line endings
rowsToObjects(rows) -> { headers: string[], objects: object[] }   // header names trimmed, matched case-insensitively against column lists
LEAD_CSV_COLUMNS = ['name','phone','email','source','intent','budgetMin','budgetMax','minBedrooms','propertyTypes','temperature','stage','lostReason','remarks','consentGiven','consentDate','consentMethod','createdAt']
LISTING_CSV_COLUMNS = ['address','unit','postalCode','listingType','price','bedrooms','bathrooms','propertyType','sizeSqft','tenure','ownerName','ownerPhone','status','description','createdAt']
leadsToCSV(leads) -> string ; listingsToCSV(listings) -> string    // header row = column list; propertyTypes joined with ';'; consentGiven 'yes'/'no'
csvToLeadInputs(text) -> { inputs: object[], errors: [{ row: number(1-based data row), message }] }
csvToListingInputs(text) -> { inputs, errors }
    // enums matched case-insensitively (e.g. 'condo' -> 'Condo', 'sale' -> 'Sale'); booleans yes/y/true/1;
    // money via parseMoney; missing required -> error for that row, row skipped; unknown columns ignored
```

### 5.13 `templates.js`
```js
TEMPLATE_FIELDS: string[]           // §3.10 list, used for the insert-field picker
buildContext({ lead, listing, viewing, agent: {name, phone} }) -> object   // flat map 'lead.name' -> string
mergeTemplate(body, context) -> { text, missing: string[] }
DEFAULT_TEMPLATES: [{ name, body }]
```
Default bodies:
- Intro: `Hi {{lead.firstName}}, this is {{agent.name}}. Thanks for your enquiry! What kind of property are you looking for, and what's your budget?`
- Viewing confirmation: `Hi {{lead.firstName}}, confirming our viewing at {{listing.address}} on {{viewing.time}}. See you there! – {{agent.name}}`
- Viewing reminder: `Hi {{lead.firstName}}, a reminder of our viewing at {{listing.address}} on {{viewing.time}}. – {{agent.name}}`
- Post-viewing follow-up: `Hi {{lead.firstName}}, thanks for viewing {{listing.address}} today. Any thoughts? Happy to arrange a second viewing. – {{agent.name}}`
- New listing match: `Hi {{lead.firstName}}, a new listing may suit you: {{listing.address}}, {{listing.bedrooms}}, {{listing.price}}. Keen to view? – {{agent.name}}`

`listing.bedrooms` in context = `formatBedrooms(n)`.

### 5.14 `auth.js`
```js
isValidPin(pin) -> boolean                  // /^\d{4,8}$/
generateSalt() -> string                    // 32 hex chars
hashPin(pin, saltHex, iterations = 1000) -> Promise<string>   // §3.13, 64 hex chars
verifyPin(pin, { pinHash, pinSalt, pinIterations }) -> Promise<boolean>
createPinRecord(pin) -> Promise<{ pinHash, pinSalt, pinIterations }>  // throws ValidationError if invalid
shouldAutoLock(lastActiveMs, nowMs, autoLockMinutes) -> boolean
lockoutRemainingMs(failedCount, lastFailMs, nowMs) -> number  // ≥5 fails -> 30000 - elapsed, min 0
```

### 5.15 `db.js`
```js
DB_NAME = 'sg-agent-crm' ; DB_VERSION = 1
STORE_NAMES = ['listings','leads','viewings','followups','activities','templates','settings']
SCHEMA = { [store]: { keyPath, indexes: [{ name, keyPath, unique: false }] } }   // §4
openDB({ name = DB_NAME, indexedDB = globalThis.indexedDB } = {}) -> Promise<Db>
deleteDatabase({ name, indexedDB } = {}) -> Promise<void>
// Db instance methods (all return Promises):
db.get(store, key) -> record|undefined
db.getAll(store) -> record[]
db.getAllByIndex(store, indexName, value) -> record[]
db.put(store, record) -> record
db.delete(store, key) -> void
db.clear(store) -> void
db.count(store) -> number
db.batch(ops: [{ type: 'put', store, value } | { type: 'delete', store, key } | { type: 'clear', store }]) -> void
    // ONE readwrite transaction across all stores involved; rejects and rolls back on any error
db.close() -> void
db.name -> string
// settings helpers
getSettings(db) -> Promise<object>        // DEFAULT_SETTINGS merged with stored
setSettings(db, patch) -> Promise<object> // writes each key; returns merged settings
```
The only rule: no `await` on non-IDB promises inside an open transaction. Use `batch` for multi-record writes.

### 5.16 `services.js` (async orchestration; the only write path used by the UI)
Every function takes `db` first and an options bag last containing `now` (default `new Date()`). Each one writes the entity changes and their activities (and the `lastActivityAt` bumps) in **one `db.batch`**.
```js
loadAll(db) -> { leads, listings, viewings, followups, templates, settings }
seedDefaults(db, {now}) -> void            // DEFAULT_TEMPLATES if !settings.templatesSeeded; sets templatesSeeded
// Listings
createListing(db, input, {now}) -> listing                       // activity create 'Listing created'
updateListing(db, id, patch, {now}) -> listing                   // activity edit summarizeChanges; no-op (no activity) if no changes
setListingStatus(db, id, status, {now}) -> listing               // §3.2
addListingPhoto(db, id, photo: {dataUrl, w, h, bytes}, {now}) -> listing      // max 8 -> ValidationError
removeListingPhoto(db, id, photoId, {now}) -> listing
deleteListing(db, id) -> void   // deletes listing, its viewings, followups with listingId and no leadId, activities with listingId and no leadId
// Leads
createLead(db, input, {now, allowDuplicate = false}) -> { lead: lead|null, duplicates: [{lead, matchedOn}] }
updateLead(db, id, patch, {now, allowDuplicate = false}) -> { lead: lead|null, duplicates }
moveLeadStage(db, id, toStage, {now, lostReason}) -> lead
deleteLeadFully(db, id) -> { viewings: n, followups: n, activities: n }
logInteraction(db, { type: 'call'|'whatsapp'|'note', leadId, listingId, summary, meta }, {now}) -> activity
    // call/whatsapp apply autoStageFor(lead,'contacted'); default summaries 'Called', 'WhatsApp sent'
// Viewings
scheduleViewing(db, { leadId, listingId, startAt, durationMin, notes }, {now, force = false}) -> { viewing: v|null, conflicts: v[] }
    // applies autoStageFor(lead,'viewing_scheduled')
recordViewingOutcome(db, id, outcome, {now, newStartAt, force = false}) -> { viewing, newViewing, followup, conflicts }
    // when Rescheduled with conflicts and !force: nothing written, returns { viewing: null, newViewing: null, followup: null, conflicts }
recordFeedback(db, id, feedback, {now}) -> { viewing, followup }
updateViewingNotes(db, id, notes, {now}) -> viewing
// Follow-ups
createFollowup(db, input, {now}) -> followup
completeFollowup(db, id, {now}) -> followup
snoozeFollowup(db, id, dueAt, {now}) -> followup
reopenFollowup(db, id, {now}) -> followup
// Timelines & lookups
getTimeline(db, { leadId } | { listingId }) -> activity[]   // sorted desc
getLeadBundle(db, id) -> { lead, viewings, followups, activities, matches }      // matches via matchListingsForLead + settings tolerance
getListingBundle(db, id) -> { listing, viewings, followups, activities, matches }
// Templates
saveTemplate(db, input /* with or without id */, {now}) -> template
deleteTemplate(db, id) -> void
// CSV
importLeadsCSV(db, text, {now, skipDuplicates = true}) -> { imported: n, skipped: [{row, reason}], errors: [{row, message}] }
importListingsCSV(db, text, {now}) -> { imported, skipped: [], errors }
exportLeadsCSV(db) -> string ; exportListingsCSV(db) -> string
// Settings / PIN
setPin(db, pin, {currentPin}) -> void      // requires currentPin when a PIN exists
clearPin(db, {currentPin}) -> void
eraseAllData(db) -> void                   // clears all stores
markNotified(db, keys: string[]) -> void   // appends to notifiedKeys, keeps last 200
```
Services throw `ValidationError` on invalid input, and `Error('Not found: <store> <id>')` when an id is missing.

### 5.17 `backup.js`
```js
BACKUP_APP_ID = 'sg-agent-crm'
exportBackup(db, {now}) -> Promise<{ app, schemaVersion: 1, exportedAt, counts: {[store]: n}, stores: {[store]: record[]} }>
    // also sets settings.lastBackupAt = now (not reflected inside the exported settings)
backupFilename(now) -> 'agent-crm-backup-2026-12-10.json'
validateBackup(obj) -> { ok, errors: string[] }   // app id, schemaVersion <= DB_VERSION, every store an array, records have id/key
importBackup(db, obj, { mode = 'replace' }) -> Promise<{ counts }>   // §3.12; preserves PIN keys and notifiedKeys; single batch
```

---

## 6. UI

### 6.1 Shell (`index.html`, `ui/app.js`)
- `index.html` contains `<header class="topbar">` (title + context actions), `<nav class="nav" data-testid="nav">`, `<main id="app">`, `<div id="modal-root">`, `<div id="toast-root" aria-live="polite">` and `<div id="lock-root">`. It loads `<script type="module" src="js/ui/app.js">`, links the manifest, and has `theme-color` meta, `apple-touch-icon` and `viewport` with `viewport-fit=cover`.
- `app.js` boot sequence:
  1. `openDB()`
  2. `seedDefaults`
  3. `navigator.storage?.persist?.()`
  4. register `sw.js`
  5. if `pinHash`, show the lock and wait for unlock
  6. `router.start()`
  7. `notify.startReminderLoop()`
- **Test hook**: if `location.search` includes `e2e=1`, set `window.__crm = { db, services, backup, models, ready: true }` after boot. Otherwise set nothing. Before step 1, also set `document.documentElement.dataset.ready = 'false'`, and set it to `'true'` once the first route has rendered.
- `ui/state.js`: `getDB()`, `setDB(db)`, `getSettingsCached()`, `refreshSettings()`, and `emit(event)`/`on(event, fn)` for `'data-changed'`.

### 6.2 Navigation
- Nav items (in order, `data-testid`): Home `nav-home` (#/), Leads `nav-leads`, Listings `nav-listings`, Pipeline `nav-pipeline`, Viewings `nav-viewings`, Templates `nav-templates`, Settings `nav-settings`.
- **Phone (< 900px)**: a fixed bottom tab bar with the first 4 items plus **More** (`nav-more` → `#/more`). The More screen lists Viewings, Templates and Settings. The tab bar respects `env(safe-area-inset-bottom)`. Tap targets are at least 44px.
- **Desktop (≥ 900px)**: a left side nav, 220px wide, with all 7 items (More hidden). Content max-width is 1100px. Lists and details use a two-column layout where noted.
- The active item gets `aria-current="page"`.

### 6.3 Router (`ui/router.js`)
```js
route(pattern, loader)   // pattern '#/leads/:id'; loader = () => import('./views/lead-detail.js')
start()                  // listens to hashchange; renders initial
navigate(hash, {replace} = {})
parseHash(hash) -> { path, params, query }   // query from '#/leads?stage=New&q=tan'
setQuery(patch)          // replaces query in current hash without adding history
```
Each view module exports `async function render(root, { params, query }) -> (cleanup?: () => void)`. On each route change the router runs the previous cleanup, clears `#app`, sets the topbar title through `setTitle(str, actions?)` from dom.js, and scrolls to the top. An unknown route shows "Not found" with a link home.

### 6.4 Routes and screens
| Route | View | Shows / actions |
|---|---|---|
| `#/` | dashboard.js | §3.11 sections. FAB "+" menu: New lead, New listing, New viewing |
| `#/leads` | leads.js | Search box `search` (debounced 200ms), filter chips/selects `filter-stage`, `filter-intent`, `filter-temperature`, `filter-source`, checkbox `filter-no-consent`, sort select `sort`; state in query string. Rows `lead-row` show name, temperature chip, stage, intent+budget, phone, and call/WhatsApp icon buttons (`btn-call`, `btn-whatsapp`). Buttons "New lead" `btn-new-lead`, "Import/Export CSV" link to settings. Count "12 leads" |
| `#/leads/new`, `#/leads/:id/edit` | lead-form.js | All §4.2 editable fields with `name` attributes = field names. propertyTypes are checkboxes. Consent fields appear when `consentGiven` is checked. `btn-save`, `btn-cancel`. Field errors show in `.field-error` next to the input. Duplicate flow §3.9 |
| `#/leads/:id` | lead-detail.js | Header: name, stage chip, temperature, intent, budget. Action bar: `btn-call` (tel:, logs call), `btn-whatsapp` (template picker), `btn-log-note`, `btn-schedule-viewing` (→ `#/viewings/new?leadId=`), `btn-add-followup`, `btn-edit`, `move-to` select. Sections: Details (incl. consent), Open follow-ups, Viewings, **Matching listings** `matches` (score, reasons, "Schedule viewing", "WhatsApp listing" using the "New listing match" template), Timeline `timeline`. Danger zone: `btn-delete-lead` (typed confirm). Desktop: details+matches in the left column, timeline on the right |
| `#/listings` | listings.js | Search `search`, `filter-status` (default `active`; also all/each), `filter-type` (Sale/Rent), `filter-property-type`, `filter-min-beds`, `filter-stale`, `sort`. Card rows `listing-row`: thumbnail, address, price, beds, status chip, "Stale 20d" badge if stale. `btn-new-listing` |
| `#/listings/new`, `#/listings/:id/edit` | listing-form.js | §4.1 fields (`name` = field names). Price label switches to "Monthly rent (S$)" when listingType = Rent. Photos: `<input type="file" accept="image/*" multiple capture="environment" name="photos">` → `photos.compressImage` → preview grid with remove buttons |
| `#/listings/:id` | listing-detail.js | Photo carousel (horizontal scroll-snap), key facts, owner with call/WhatsApp, status `status-select` (logs status change), status history, viewings, **Matching leads** `matches` (score, reasons, WhatsApp with the "New listing match" template, schedule viewing), timeline, `btn-log-note`, `btn-edit`, `btn-delete-listing` |
| `#/pipeline` | pipeline.js | Board `board`: 6 columns `kanban-column-<Stage>` (e.g. `kanban-column-New`) with a count header. Phone: horizontal scroll with `scroll-snap-type: x mandatory`, column width 85vw. Desktop: 6 columns visible (min 180px each, horizontal scroll if needed). Card `lead-card` (`data-id`) shows name, temperature dot, budget, next follow-up date; tap → detail; `move-to` select on each card. Choosing Lost opens a modal with `lost-reason` (select of presets + text input when Other; required) and `btn-confirm-lost`. Desktop drag-and-drop (HTML5 DnD) uses the same service call. Toggle "Show Won/Lost" (default shown) |
| `#/viewings` | viewings.js | Tabs: Upcoming (default), Needs outcome, Past. Rows `viewing-row`: date/time, lead, address, outcome chip. `btn-new-viewing` |
| `#/viewings/new` | viewing-form.js | Query prefill `leadId`, `listingId`. Lead picker and listing picker (searchable `<select>` with a filter input), date `name=date`, time `name=time`, duration `name=durationMin`, notes. On save, conflicts → `conflict-warning` + `btn-save-anyway`. After saving, offer "Send confirmation via WhatsApp" |
| `#/viewings/:id` | viewing-detail.js | Details, call/WhatsApp lead. If Scheduled: outcome buttons `btn-outcome-done`, `btn-outcome-noshow`, `btn-outcome-reschedule` (date/time inputs then confirm), `btn-outcome-cancel`. Feedback form `feedback-form`: rating 1–5 as 5 radio buttons `name=rating`, `objections` textarea, `nextAction` (required), `nextActionDate` (required, default +2 days) + `nextActionTime` (default 09:00), `btn-save-feedback`. After feedback the linked follow-up appears |
| `#/templates` | templates.js | List, plus create/edit form (`name`, `body`, field-insert buttons from TEMPLATE_FIELDS that insert at the cursor), live preview with sample data, delete |
| `#/settings` | settings.js | Sections: **Profile** (agentName, agentPhone). **Rules** (matchTolerancePct, staleDays, defaultViewingMinutes, viewingReminderMinutes). **Security** (Set/Change/Remove PIN `btn-set-pin`, autoLockMinutes, "Lock now" `btn-lock-now`, honesty note). **Notifications** (enable → `Notification.requestPermission()`, status text, honesty note §1.4, "Send test"). **Backup** (`btn-export-backup`, `input-restore-backup` file + mode select + confirm, last backup date). **CSV** (`btn-export-leads-csv`, `btn-export-listings-csv`, `input-import-leads-csv`, `input-import-listings-csv`, import result summary `import-result`). **Danger** (Erase all data). App version |
| `#/more` | more.js | Phone-only list of Viewings, Templates, Settings |

### 6.5 Shared components
- `dom.js`: `h(tag, attrs, ...children)` (attrs support `class`, `dataset`, `on<Event>`, booleans), `esc(str)`, `qs`, `qsa`, `setTitle`, `fmt` re-exports. **Never set innerHTML with user data unescaped.**
- `components/modal.js`: `openModal({ title, body: Node, actions: [{label, variant, onClick, testid}] }) -> { close }`, `confirmDialog({ title, message, confirmLabel, danger, typeToConfirm }) -> Promise<boolean>`. Esc and backdrop close it. Focus is trapped. On phone it is a bottom sheet, on desktop centred.
- `components/toast.js`: `toast(message, { type: 'info'|'success'|'error', undo?: fn, ms = 3000 })`. Element `data-testid="toast"`.
- `components/form.js`: `formValues(formEl) -> object` (numbers for `type=number`, booleans for checkboxes, arrays for checkbox groups sharing a name, `''` → null), `showErrors(formEl, errors)`, `clearErrors(formEl)`.
- `components/timeline.js`: `renderTimeline(activities) -> Node` (icon, label, summary, relative time, absolute time in title).
- `contact.js`: `callLead(db, lead)` sets `location.href = telLink`, logs a call, and handles a missing or invalid phone with a toast. `openWhatsApp(db, { lead, listing, viewing })` opens the template picker modal (§3.10), then `window.open(waLink, '_blank')` and logs.
- `photos.js`: `compressImage(file, { maxEdge = 1280, quality = 0.72, maxBytes = 350_000 }) -> Promise<{ id, dataUrl, w, h, bytes }>` using `createImageBitmap` + canvas `toDataURL('image/jpeg')`. It steps quality down to 0.5 and then maxEdge to 960 if still too big.
- `notify.js`: `notificationsSupported()`, `requestPermission()`, `startReminderLoop()` (runs on launch, every 60 s, and on visibilitychange visible): `computeDueReminders` → show via `registration.showNotification(title, {body, tag, icon})` or fall back to `new Notification` → `services.markNotified`. It runs only if `settings.notificationsEnabled` and permission is `granted`. A click focuses the app (SW `notificationclick`).
- `lock.js`: `showLock(): Promise<void>` (resolves on correct PIN), `installAutoLock()`. Elements: `lock-screen`, `pin-input` (`inputmode="numeric"`, `type="password"`), `btn-unlock`, `lock-error`.

### 6.6 Styling
- CSS custom properties: `--brand #0f766e`, `--danger #b91c1c`, `--warn #b45309`, `--ok #15803d`, plus neutral greys. Uses system fonts. Base 16px (prevents iOS zoom).
- Mobile-first. One breakpoint `@media (min-width: 900px)`. Supports `prefers-color-scheme: dark` through variables.
- Chips: stage, status, temperature (Hot red, Warm amber, Cold blue), outcome. Elements have visible focus rings and meet WCAG AA contrast.

### 6.7 Service worker and manifest
- `sw.js`: `const CACHE = 'crm-v1'`. `APP_SHELL` lists every file under app/ (index.html, css, every js file in §2.1, manifest, icons) using relative paths, plus `'./'`.
  - `install`: `cache.addAll(APP_SHELL)` and `skipWaiting`.
  - `activate`: delete old caches and `clients.claim()`.
  - `fetch`: same-origin GET goes cache-first, falling back to network, and caches successful responses. Navigation requests fall back to `index.html`.
  - `notificationclick`: focus or open `./#/`.
  - Bump `CACHE` on every release. The Settings screen shows "Update available — reload" when a new SW is waiting.
- `manifest.json`: `name "Agent CRM"`, `short_name "CRM"`, `start_url "./#/"`, `scope "./"`, `display "standalone"`, `background_color "#ffffff"`, `theme_color "#0f766e"`, icons for svg (any), 192, 512, and 512 maskable.

---

## 7. Test plan

### 7.1 Unit (Vitest, `tests/unit/`, TZ=Asia/Singapore, fixed `now` values)
Use `import { IDBFactory } from 'fake-indexeddb'` and `openDB({ name: 'test-' + uid(), indexedDB: new IDBFactory() })` per test.

**dates.test.js**: startOfDay and endOfDay are local; `fromDateTimeInputs('2026-12-14','15:00')` → `'2026-12-14T07:00:00.000Z'`; `formatTime` covers noon, midnight and 3pm; `formatDateTime` matches the exact string; `daysBetween` across a month boundary; `formatRelative` gives today, tomorrow and 3d ago.
**format.test.js**: formatSGD grouping and null; formatPrice for Sale and Rent; formatBudget in all 4 forms plus Rent `/mo`; parseMoney on `'S$1,200,000'`, `'1.2m'`, `'3.5k'`, `'abc'` → null.
**phone.test.js**: `'9123 4567'`, `'+65 9123-4567'`, `'6591234567'`, `'(65) 9123 4567'`, `'006591234567'` all → `+6591234567`. `'61234567'` → +6561234567. `'71234567'` → null. `'+44 7700 900123'` → +447700900123. `''` and `'abc'` → null. telLink; waLink with text encoding (spaces, `&`, emoji); formatPhone.
**duplicates.test.js**: email case and whitespace; phone match across formats; excludes self by id; matchedOn lists both; `dedupeRows` catches an in-file duplicate and an existing duplicate; no false positive on null values.
**models.test.js**: createLead defaults (stage New, temperature Warm, propertyTypes [], stageHistory length 1); `''` → null; required errors; budgetMin > budgetMax error; invalid phone error; consent requires date and method. createListing coerces price `'S$1,200,000'`; `Sold` on a Rent listing errors; bedrooms 0 is allowed; statusHistory is initialised. createViewing derives endAt. `diffFields` handles arrays.
**matching.test.js**: Buy lead never matches a Rent listing (and vice versa); Won/Lost lead excluded; Sold/Rented listing excluded; Under offer included with a warning and 10 fewer points; price exactly at budgetMax passes (40 pts); 9.9% over passes (20 pts, reason text); 10.1% over fails; below budgetMin fails; no budget → 10 pts; bedrooms below min fails, equal/+1 → 30, +2 → 20; propertyTypes filter; sort order and ties; tolerancePct 0; `matchLeadsForListing` symmetric results; failures strings.
**pipeline.test.js**: move to Lost without a reason throws, with one stores lostReason and history; reopen from Lost clears lostReason; same-stage no-op; summary text; autoStageFor matrix (New + contacted → Contacted; Viewing + contacted → null; Contacted + viewing_scheduled → Viewing; Offer + viewing_scheduled → null); groupByStage ordering.
**viewings.test.js**: overlap (partial, contained, identical) → true; touching edges → false; non-Scheduled ignored; self ignored; default 30 min; applyOutcome transitions (valid, invalid, Done↔No-show); Rescheduled requires newStartAt and produces linked viewings; applyFeedback validation (rating 0/6, empty nextAction, missing due) and auto-Done; needsOutcome.
**followups.test.js**: overdue/today/upcoming at day boundaries (23:59 vs 00:00 local); done excluded; staleListings at 13 vs 14 vs 15 days, uses createdAt when lastActivityAt is missing, ignores Sold/Rented, custom staleDays; isBackupDue cases; buildDashboard composition with deleted lead → null; digestLine pluralisation and 'All clear today'; computeDueReminders (viewing within 60 min, not after start, excludes notified keys, one followups key per day).
**activity.test.js**: makeActivity requires a link and a valid type; summarizeChanges money formatting and `+N more`; sortTimeline.
**query.test.js**: listing q search on address/postal; status 'active'; price range; stale filter; each sort; lead q matches phone digits `'9123'` and email; noConsent; sort temperature.
**csv.test.js**: parse quoted comma, escaped quotes, newline in a quoted field, CRLF, BOM, empty fields, trailing newline; toCSV quoting and `=` injection prefix; round trip `parseCSV(toCSV(rows))` deep-equals the rows; csvToLeadInputs enum case-insensitivity, propertyTypes `'Condo;HDB'`, bad row → error with row number; listings missing price → error; leadsToCSV header row.
**templates.test.js**: merge all fields; whitespace in braces; unknown → '' + missing; repeated placeholder; missing viewing → `viewing.time` in missing; firstName; Rent price `/mo`.
**auth.test.js**: isValidPin; hashPin deterministic for the same salt, different for a different salt, 64 hex; verifyPin true/false; shouldAutoLock boundary; lockoutRemainingMs.
**db.test.js**: openDB creates all stores and indexes; put/get/getAll/getAllByIndex/delete/count/clear; batch atomicity (a batch with an invalid op rolls back an earlier put); getSettings merges defaults; setSettings.
**services.test.js** (fake-indexeddb):
- createLead logs a create activity and sets lastActivityAt; the duplicate returns `lead:null` with duplicates; allowDuplicate saves.
- updateLead logs a diff and creates no activity when nothing changed.
- logInteraction call moves New → Contacted, with 2 activities (call + stage auto).
- scheduleViewing moves Contacted → Viewing, returns conflicts without saving, saves with force, and bumps the listing's lastActivityAt.
- recordFeedback creates a follow-up, sets outcome Done, and on a second record updates the same follow-up.
- No-show creates a follow-up due tomorrow at 09:00. Reschedule creates the linked viewing.
- setListingStatus appends history and an activity. A listing with an activity 15 days ago is stale, and one 1 day ago is not (via buildDashboard on loadAll).
- deleteLeadFully removes all linked records and leaves other leads' records intact.
- importLeadsCSV skips an existing duplicate and an in-file duplicate, and reports errors. exportLeadsCSV round-trips through import into a fresh DB.
- moveLeadStage to Lost without a reason rejects.
- setPin/clearPin require currentPin.
- seedDefaults is idempotent (5 templates once).
**backup.test.js**: export includes all stores and counts and sets lastBackupAt; validateBackup rejects a wrong app id, a non-array store, or a future schemaVersion; importBackup replace clears the existing records first; merge upserts; PIN settings are preserved on restore; a full round trip into a fresh DB gives equal data.

### 7.2 E2E (Playwright, `tests/e2e/`; both `phone` and `desktop` projects run every spec)
`helpers.js`:
- `gotoApp(page, hash = '#/')` → `page.goto('/?e2e=1' + hash)`, then wait for `html[data-ready="true"]`.
- `seed(page, fn)` runs `page.evaluate` with `window.__crm` and calls services, with an optional `now`.
- `nav(page, name)`: on phone, if the item is not in the tab bar, tap `nav-more` first.
- Fresh context per test, so the DB is empty.

Scenarios:
1. **smoke.spec**: the app loads; nav shows a bottom bar on phone and a side nav on desktop (check computed position or bounding box); every route renders without console errors.
2. **listings.spec**: create a Sale condo listing via the form, see it in the list; search by address; filter Rent hides it; edit the price → the timeline shows "Edited: price …"; change status to Under offer → status history shows 2 entries; a Rent listing cannot be set to Sold (option absent or error).
3. **leads.spec**: create a lead; a phone in the `9123 4567` format shows `+65 9123 4567`; a duplicate phone `+6591234567` on a second lead shows `dup-warning`, and "Save anyway" creates it; the `btn-call` href or navigation starts with `tel:+65`; the WhatsApp flow picks the "Intro" template, previews the merged name, and the popup URL starts with `https://wa.me/6591234567?text=` (use `page.waitForEvent('popup')`); timeline shows call/WhatsApp activities; filter by stage and temperature; sort by name.
4. **pipeline.spec**: seed 3 leads; the board shows 6 columns; on phone the board scrolls horizontally (scrollWidth > clientWidth); move a lead New → Contacted via `move-to`; moving to Lost opens the modal, saving without a reason shows an error, and with a reason moves the card into `kanban-column-Lost`; lead detail shows the lost reason.
5. **viewings.spec**: seed a lead and a listing; schedule a viewing for today at 15:00 from lead detail → the lead stage becomes Viewing; schedule a second one at 15:15 → `conflict-warning`, "Save anyway" works; at 15:30 → no warning; dashboard `dash-today-viewings` shows both; record Done + feedback (rating 4, nextAction "Send floor plan", due tomorrow) → follow-up visible on lead detail; reschedule flow; No-show creates a follow-up.
6. **dashboard.spec** (seed with past `now`): an overdue follow-up shows `is-overdue`; one due today shows; a listing created 20 days ago with no activity appears in `dash-stale-listings`, and logging a note on it removes it; completing a follow-up removes it; the digest line counts are correct; the backup reminder shows when data exists and there is no backup.
7. **matching.spec**: seed a Buy lead with budget 1.2M and min 3 beds, plus listings (Sale 1.25M 3br, Sale 1.4M 3br, Rent 4k 3br, Sale 1.1M 2br, Sold 1.0M 3br); lead detail `matches` shows only the 1.25M listing with the reason "Over budget by 4%"; listing detail of that listing shows the lead under matching leads.
8. **templates.spec**: create a template with `{{lead.name}} {{listing.price}}`, and the preview shows sample values; use it from listing matches and check the popup URL text contains the merged price `S%241%2C250%2C000`.
9. **csv.spec**: import a leads CSV (setInputFiles from a buffer) with a quoted comma remark, one in-file duplicate and one bad row → `import-result` shows "2 imported, 1 skipped, 1 error"; export leads CSV (`page.waitForEvent('download')`), and the content has a header + 2 rows.
10. **backup.spec**: seed data; export backup (download JSON, check its stores); erase all data (typed confirm) → lists empty; restore the file → data back; the dashboard backup reminder disappears after export.
11. **privacy.spec**: set PIN 1234 → reload → `lock-screen` visible and `#app` empty; wrong PIN shows `lock-error`; correct PIN unlocks; auto-lock with `autoLockMinutes` 1 via `page.clock` (install the clock before goto, `fastForward('01:05')`) → locked; PDPA: consent checked requires a method; delete lead fully → its viewings and follow-ups gone (verify via `__crm.db.getAll`).
12. **offline.spec** (desktop project only is acceptable): load the app, wait for `navigator.serviceWorker.ready` and the controller (reload once), `context.setOffline(true)`, reload → the app renders; creating a lead offline works.
13. **responsive.spec**: on phone there is no horizontal page overflow on `#/`, `#/leads`, `#/listings/new` (`document.documentElement.scrollWidth <= 390`); tap targets of nav are ≥ 44px tall; on desktop the lead detail is two-column.

---

## 8. Work packages (for parallel agents)
| Pkg | Owns | Depends on contract |
|---|---|---|
| A | core: dates, format, models, phone, duplicates, matching, pipeline, viewings, followups, activity, query, csv, templates, auth + their unit tests | §3, §5.1–5.14 |
| B | core: db, services, backup + their unit tests; package.json, vitest.config.js | §4, §5.15–5.17 (imports A's APIs) |
| C | shell: index.html, styles.css, ui/app.js, router, state, dom, components/*, contact, notify, lock, photos, sw.js, manifest, icons, serve.mjs, make-icons.mjs | §6.1–6.3, 6.5–6.7 |
| D | ui/views/* | §6.4 (calls services only, never db.put directly) |
| E | playwright.config.js, tests/e2e/* | §7.2, `data-testid`s in §6 |

`data-testid` values in this spec are exact. Views may add more but must not rename these.

---

## 9. Acceptance criteria
- [ ] `npm run serve` serves the app at http://localhost:5173. It works with no network after the first load (SW), and installs as a PWA (valid manifest, icons, SW).
- [ ] `npm test` passes, with every §7.1 case implemented. Core modules import nothing from `ui/` and touch no DOM globals.
- [ ] `npm run test:e2e` passes on both `phone` (390×844) and `desktop` (1280×800) projects using installed Chrome.
- [ ] Listings: CRUD with every §4.1 field, photos (compressed, ≤ 8), status history with timestamps, Sale/Rent-specific statuses, search/filter/sort.
- [ ] Leads: CRUD with every §4.2 field, temperature, intent, PDPA consent, duplicate warning on phone/email, search/filter/sort, full delete.
- [ ] Pipeline board with 6 columns: mobile horizontal scroll + "move to" on each card; Lost requires a reason; auto-moves per §3.4.
- [ ] Viewings: scheduling with a double-booking warning (30 min default, overlap rule); outcomes Done/No-show/Rescheduled/Cancelled; feedback (rating, objections, next action + due) creates or updates a follow-up.
- [ ] Dashboard: today's viewings, needs outcome, follow-ups due incl. overdue, stale listings (14-day rule driven by activities), digest line, backup reminder.
- [ ] Matching in both directions respects intent, budget ± tolerance, bedrooms, property type and status/stage, with a score and reasons.
- [ ] Every create, edit, status, stage, viewing, feedback, follow-up, call, WhatsApp and note write logs an activity, and timelines show on lead and listing.
- [ ] Tap-to-call `tel:+65…`. WhatsApp `wa.me/65…` with a merged template text. SG normalisation per §3.9.
- [ ] Templates CRUD with merge fields and 5 defaults seeded once.
- [ ] Notifications: permission flow, reminders while open or on launch, honest limitations text.
- [ ] CSV import/export for leads and listings (quoted fields, dedupe on import, per-row errors).
- [ ] JSON backup/restore of all stores (replace and merge), lastBackupAt, reminder after 7 days.
- [ ] PIN lock (SHA-256 + salt, iterated), auto-lock after inactivity, lockout after 5 failures, erase-all escape hatch, honest "not encryption" note.
- [ ] Layout: bottom tab bar < 900px, side nav ≥ 900px, no horizontal overflow on phone, ≥ 44px tap targets, dark mode, keyboard accessible modals.
- [ ] No user-provided string is ever inserted as unescaped HTML.
