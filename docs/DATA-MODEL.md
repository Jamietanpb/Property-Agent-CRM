# Agent CRM — Data Model

This document describes how Agent CRM stores data. The source of truth is the code: `app/js/core/models.js` (enums, factories, validation), `app/js/core/db.js` (schema), `app/js/core/services.js` (write rules), `app/js/core/backup.js` and `app/js/core/csv.js`. Where the code differs from or adds to `docs/SPEC.md`, this document follows the code, and the difference is marked **(code)**.

## Database

| Property | Value |
|---|---|
| Engine | IndexedDB (browser-local, per origin and per browser profile) |
| Name | `sg-agent-crm` (`DB_NAME`) |
| Version | `1` (`DB_VERSION`) |
| Stores | `listings`, `leads`, `viewings`, `followups`, `activities`, `templates`, `settings` (`STORE_NAMES`) |
| Upgrade | `onupgradeneeded` creates every store and index from `SCHEMA` when `oldVersion < 1`. Future versions add `if (oldVersion < N)` blocks. |

General conventions:

- Every entity has an `id` (a string from `crypto.randomUUID()`), plus `createdAt` and `updatedAt` as ISO 8601 UTC strings (`toISOString()`). Activities have no `updatedAt`, and their `createdAt` equals `at`.
- Unset optional fields are stored as `null`, never `undefined` or `''`. The factories trim strings and convert blank strings to `null`.
- Numbers are JS numbers, never strings. Money is SGD. Rent prices and budgets are **monthly**.
- Dates are shown and compared in the device's local timezone. Day-based rules (overdue, due today, stale) use local start and end of day.
- All indexes are non-unique and single-field (`keyPath` = field name). Records with a `null` index value are simply not indexed.
- Writes go through `services.js`. Each one commits the entity changes, its activity records and any `lastActivityAt` updates in **one** `db.batch` (one readwrite transaction).

## Enums (`models.js`)

| Constant | Values |
|---|---|
| `LISTING_TYPES` | `Sale`, `Rent` |
| `PROPERTY_TYPES` | `HDB`, `Condo`, `Landed`, `Commercial` |
| `TENURES` | `Freehold`, `99-year`, `999-year`, `NA` |
| `LISTING_STATUSES` | `Available`, `Under offer`, `Sold`, `Rented` |
| `LEAD_INTENTS` | `Buy`, `Rent` |
| `LEAD_SOURCES` | `Referral`, `PropertyGuru`, `99.co`, `EdgeProp`, `Facebook`, `Instagram`, `TikTok`, `Walk-in`, `Signboard`, `Cold call`, `Door Knock Lead`, `Website`, `Other` |
| `TEMPERATURES` | `Hot`, `Warm`, `Cold` |
| `STAGES` | `New`, `Contacted`, `Viewing`, `Offer`, `Won`, `Lost` |
| `LOST_REASONS` | `Budget mismatch`, `Bought/rented elsewhere`, `Not responsive`, `Changed plans`, `Financing issue`, `Other`. These are UI presets; any non-empty text is accepted. |
| `CONSENT_METHODS` | `Verbal`, `WhatsApp`, `Email`, `Written form`, `Other` |
| `VIEWING_OUTCOMES` | `Scheduled`, `Done`, `No-show`, `Rescheduled`, `Cancelled` |
| `FOLLOWUP_STATUSES` | `open`, `done` |
| `FOLLOWUP_SOURCES` | `manual`, `feedback`, `no-show` |
| `ACTIVITY_TYPES` | `create`, `edit`, `status`, `stage`, `viewing`, `viewing_outcome`, `feedback`, `followup`, `followup_done`, `call`, `whatsapp`, `note`, `import`, `photo` |

`INTENT_TO_LISTING_TYPE = { Buy: 'Sale', Rent: 'Rent' }`

---

## Stores

The "Req" column means the field is required, that is, validation fails if it is missing. "Derived" fields are computed by the factory or service and never entered directly.

### `listings` (keyPath `id`)

Indexes: `status`, `listingType`, `updatedAt`, `lastActivityAt`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `address` | string | ✓ | trimmed, non-empty |
| `unit` | string \| null | | for example `#08-123` |
| `postalCode` | string \| null | | exactly 6 digits if set |
| `listingType` | `LISTING_TYPES` | ✓ | |
| `price` | number | ✓ | > 0. Total SGD for Sale, monthly for Rent. Input goes through `parseMoney` (`S$1,200,000`, `1.2m`, `3.5k`). |
| `bedrooms` | integer | ✓ | 0–20 (0 = studio) |
| `bathrooms` | integer \| null | | 0–20 if set **(code: range enforced)** |
| `propertyType` | `PROPERTY_TYPES` \| null | | |
| `sizeSqft` | number \| null | | > 0 |
| `tenure` | `TENURES` \| null | | |
| `ownerName` | string \| null | | |
| `ownerPhone` | string \| null | | as entered |
| `ownerPhoneNorm` | string \| null | derived | `normalizePhone(ownerPhone)` (E.164) or null |
| `status` | `LISTING_STATUSES` | ✓ | default `Available`. `Sold` requires `listingType = Sale`, and `Rented` requires `Rent`. |
| `statusHistory` | `{status, at}[]` | ✓ | at least 1 entry. The first entry is `{status, at: createdAt}`. |
| `photos` | `{id, dataUrl, w, h, bytes}[]` | ✓ | default `[]`, max 8. `dataUrl` is a JPEG data URL (compressed on the device to a longest edge of about 1280px and about 350 KB or less). |
| `description` | string \| null | | |
| `lastActivityAt` | ISO | ✓ | set to `createdAt` on create, then bumped by every activity linked to the listing |
| `createdAt`, `updatedAt` | ISO | ✓ | |

Editable through `updateListing`: `LISTING_EDITABLE_FIELDS` = `address, unit, postalCode, listingType, price, bedrooms, bathrooms, propertyType, sizeSqft, tenure, ownerName, ownerPhone, description`. `status` changes only through `setListingStatus` (setting the same status again is a no-op **(code)**). `photos` change only through `addListingPhoto` and `removeListingPhoto`.

### `leads` (keyPath `id`)

Indexes: `stage`, `intent`, `phoneNorm`, `emailNorm`, `updatedAt`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `name` | string | ✓ | trimmed, non-empty |
| `phone` | string \| null | | as entered. If set, it must normalise. |
| `phoneNorm` | string \| null | derived | E.164, for example `+6591234567` |
| `email` | string \| null | | as entered. If set, it must be valid. |
| `emailNorm` | string \| null | derived | trimmed and lowercased |
| `source` | `LEAD_SOURCES` \| null | | |
| `intent` | `LEAD_INTENTS` | ✓ | default `Buy` |
| `budgetMin` | number \| null | | ≥ 0. Monthly for Rent. Parsed with `parseMoney`. |
| `budgetMax` | number \| null | | ≥ 0, and ≥ `budgetMin` when both are set |
| `minBedrooms` | integer \| null | | 0–20 |
| `propertyTypes` | `PROPERTY_TYPES[]` | ✓ | default `[]` (= any). A string input is split on `;`, `,` or `\|`. |
| `temperature` | `TEMPERATURES` | ✓ | default `Warm` |
| `stage` | `STAGES` | ✓ | default `New`. The factory honours `input.stage` (used by CSV import) **(code)**. |
| `stageHistory` | `{stage, at, reason}[]` | ✓ | at least 1 entry. The first is `{stage, at: createdAt, reason}`, where `reason` is the lost reason or `null`. |
| `stageChangedAt` | ISO | ✓ | |
| `lostReason` | string \| null | | required if and only if `stage = Lost`. It is cleared to `null` when the lead moves out of Lost. |
| `remarks` | string \| null | | the latest status/action on the lead ("Called, no answer"). Shown and edited inline on the Leads list; searchable. |
| `remarksUpdatedAt` | ISO \| null | | set by `createLead`/`updateLeadFields` when `remarks` is set or changes; `null` when remarks are blank. Leads saved before this field existed have no value until their remarks next change (no migration needed; not indexed, not in CSV). |
| `consentGiven` | boolean | ✓ | default `false`. Input accepts `true/yes/y/1/on`. |
| `consentDate` | `'YYYY-MM-DD'` \| null | | required when `consentGiven` |
| `consentMethod` | `CONSENT_METHODS` \| null | | required when `consentGiven` |
| `consentNotes` | string \| null | | |
| `lastActivityAt` | ISO | ✓ | set to `createdAt` on create, then bumped by every activity linked to the lead |
| `createdAt`, `updatedAt` | ISO | ✓ | |

Editable through `updateLead`: `LEAD_EDITABLE_FIELDS` = `name, phone, email, source, intent, budgetMin, budgetMax, minBedrooms, propertyTypes, temperature, remarks, consentGiven, consentDate, consentMethod, consentNotes`. `stage`, `stageHistory` and `lostReason` change only through `moveLeadStage` and auto-moves.

**(code)** `setRemarksForLeads(db, ids, remarks, { onlyEmpty = false, logWhatsApp = false, whatsappSummary })` sets the same `remarks` on many leads in **one** `db.batch` (Leads list → **Select** → **Set remarks**). Each lead whose remarks change gets an `edit` activity with `meta.bulk = true`, so the old remark stays on its timeline. `onlyEmpty` skips leads that already have remarks. `logWhatsApp` also logs a `whatsapp` activity per lead (for messages sent outside the app) and makes the same New → Contacted auto-move as `logInteraction`. Blank remarks are rejected. Returns `{ updated, skipped, missing }`. `query.leadsByPhones(leads, phones)` matches numbers in any format (`6591234567`, `+65 9123 4567`, `91234567`) for the Leads list's `#/leads?select=…&remark=…&wa=…` link.

**Phone normalisation** (`normalizePhone`): trim. Then take the digits only, stripping a leading `00`. 8 digits starting with 3, 6, 8 or 9 become `+65…`. 10 digits that start with `65` followed by 3, 6, 8 or 9 become `+…`. A number written with `+` or `00` and 8–15 digits becomes `+…` (foreign). Anything else is invalid (`null`).

**Duplicates**: a lead is a duplicate of another when their non-null `phoneNorm` or non-null `emailNorm` are equal. `name` is never used. In `updateLead`, the check runs only when `phoneNorm` or `emailNorm` actually changed **(code)**.

### `viewings` (keyPath `id`)

Indexes: `leadId`, `listingId`, `startAt`, `outcome`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `leadId` | string | ✓ | → `leads.id` |
| `listingId` | string | ✓ | → `listings.id` |
| `startAt` | ISO | ✓ | |
| `durationMin` | integer | ✓ | 5–480. The default is `settings.defaultViewingMinutes` (30). |
| `endAt` | ISO | derived | `startAt + durationMin` |
| `outcome` | `VIEWING_OUTCOMES` | ✓ | default `Scheduled` |
| `outcomeAt` | ISO \| null | | set when the outcome changes |
| `notes` | string \| null | | |
| `feedback` | object \| null | | `{rating, objections, nextAction, nextActionDueAt, notes, recordedAt}` (see below) |
| `followupId` | string \| null | | → `followups.id` (the follow-up created from feedback) |
| `rescheduledFromId` | string \| null | | → `viewings.id` (the earlier viewing) |
| `rescheduledToId` | string \| null | | → `viewings.id` (the replacement viewing) |
| `createdAt`, `updatedAt` | ISO | ✓ | |

`feedback` object:

| Field | Type | Req | Notes |
|---|---|---|---|
| `rating` | integer | ✓ | 1–5 |
| `objections` | string \| null | | |
| `nextAction` | string | ✓ | trimmed, non-empty. It becomes the follow-up title. |
| `nextActionDueAt` | ISO | ✓ | It becomes the follow-up `dueAt`. |
| `notes` | string \| null | | |
| `recordedAt` | ISO | ✓ | |

Outcome transitions:

- From `Scheduled`, a viewing can move to `Done`, `No-show`, `Rescheduled` (needs `newStartAt`) or `Cancelled`.
- After that, only the corrections `Done ↔ No-show` are allowed.
- Re-applying the current outcome through the service is a no-op **(code)**.
- Feedback can be recorded only on a `Scheduled` viewing (which it sets to `Done`) or a `Done` one.

**Conflict (double booking)**: two viewings conflict when they are different viewings, the other one is `Scheduled`, and their half-open `[start, end)` windows overlap. A conflict is a warning: the service returns conflicts and writes nothing unless it is called with `force: true`.

### `followups` (keyPath `id`)

Indexes: `leadId`, `listingId`, `dueAt`, `status`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `title` | string | ✓ | |
| `dueAt` | ISO | ✓ | The UI defaults the time to 09:00 local. |
| `status` | `open` \| `done` | ✓ | default `open` |
| `doneAt` | ISO \| null | | set by `completeFollowup`, cleared by `reopenFollowup` |
| `leadId` | string \| null | | at least one of `leadId` and `listingId` is required |
| `listingId` | string \| null | | |
| `viewingId` | string \| null | | set for `feedback` and `no-show` follow-ups |
| `source` | `FOLLOWUP_SOURCES` | ✓ | default `manual` |
| `notes` | string \| null | | |
| `createdAt`, `updatedAt` | ISO | ✓ | |

Due rules (local time): **overdue** means `open` and `dueAt < startOfDay(now)`. **Due today** means `open` and the due time is within today. **Upcoming** means `open` and after today.

- A no-show creates `{source: 'no-show', title: 'Follow up no-show: <address>', dueAt: tomorrow 09:00 local}`.
- Feedback creates or updates `{source: 'feedback', title: nextAction, dueAt: nextActionDueAt}`. If the linked follow-up is already `done`, a new one is created instead **(code)**.

### `activities` (keyPath `id`)

Indexes: `leadId`, `listingId`, `at`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `at` | ISO | ✓ | |
| `createdAt` | ISO | ✓ | equals `at` (there is no `updatedAt`) |
| `type` | `ACTIVITY_TYPES` | ✓ | |
| `leadId` | string \| null | | at least one of `leadId` and `listingId` is required |
| `listingId` | string \| null | | |
| `viewingId` | string \| null | | |
| `summary` | string | ✓ | human-readable timeline text |
| `meta` | object | ✓ | default `{}` |

Timeline order: `at` descending, then `id` ascending. Writing an activity sets `lastActivityAt = at` on the linked lead and listing in the same transaction.

#### Activity types

| Type | Label | Written by | Example summary | `meta` |
|---|---|---|---|---|
| `create` | Created | `createListing`, `createLead` | `Listing created` / `Lead created` | `{}` |
| `edit` | Edited | `updateListing`, `updateLead`, `setRemarksForLeads`, `updateViewingNotes` | `Edited: price S$1,200,000 → S$1,150,000; bedrooms 3 → 4` (at most 3 changes, then `; +N more`; long values cut to 40 characters) / `Viewing notes updated` | `{changes: [{field, from, to}], bulk?: true}` |
| `status` | Status | `setListingStatus` | `Status: Available → Under offer` | `{from, to}` |
| `stage` | Stage | `moveLeadStage`, auto-moves | `Stage: Viewing → Lost — Budget mismatch` | `{from, to, reason?, auto?: true}` |
| `viewing` | Viewing | `scheduleViewing` | `Viewing scheduled: <address> on Sat, 14 Dec 2026, 3:00 pm` | `{startAt, conflicts: [viewingId]}` |
| `viewing_outcome` | Viewing outcome | `recordViewingOutcome` | `Viewing done: <address>` / `Viewing no-show: <address> — follow-up created` / `Viewing rescheduled: <address> to <datetime>` / `Viewing cancelled: <address>` | `{from, to, followupId?, newViewingId?, conflicts?}` |
| `feedback` | Feedback | `recordFeedback` | `Feedback ★4: Send floor plan (due Sat, 12 Dec 2026)` | `{rating, objections, followupId}` |
| `followup` | Follow-up | `createFollowup`, `snoozeFollowup`, `reopenFollowup` | `Follow-up: <title> (due <date>)` / `Follow-up moved to <date>` / `Follow-up reopened: <title>` | `{followupId, from?, to?}` |
| `followup_done` | Follow-up done | `completeFollowup` | `Follow-up done: <title>` | `{followupId}` |
| `call` | Call | `logInteraction` | `Called` (default) | caller-defined |
| `whatsapp` | WhatsApp | `logInteraction`, `setRemarksForLeads` (when `logWhatsApp`) | `WhatsApp sent` (default) / `WhatsApp sent (<template>)` | `{templateId}` / `{bulk: true}` |
| `note` | Note | `logInteraction` | the note text (required) | caller-defined |
| `import` | Imported | `importLeadsCSV`, `importListingsCSV` | `Imported from CSV` | `{}` |
| `photo` | Photo | `addListingPhoto`, `removeListingPhoto` | `Photo added` / `Photo removed` | `{photoId}` |

Not logged:

- Template saves and deletes, because templates are not linked to a lead or listing.
- Settings changes.
- `deleteLeadFully` and `deleteListing`, which leave no trace.
- No-op updates.

### `templates` (keyPath `id`)

Index: `name`.

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | ✓ | UUID |
| `name` | string | ✓ | |
| `body` | string | ✓ | non-blank. Stored untrimmed. Uses `{{ path }}` placeholders. |
| `isDefault` | boolean | ✓ | `true` for the 5 seeded templates |
| `createdAt`, `updatedAt` | ISO | ✓ | |

`seedDefaults` creates the five `DEFAULT_TEMPLATES` (Intro, Viewing confirmation, Viewing reminder, Post-viewing follow-up, New listing match) only if `settings.templatesSeeded` is false **and** the store is empty. It then sets `templatesSeeded = true`.

Merge fields (`TEMPLATE_FIELDS`): `lead.name`, `lead.firstName`, `lead.phone`, `lead.email`, `lead.budget`, `listing.address`, `listing.price`, `listing.bedrooms`, `listing.type`, `listing.propertyType`, `listing.size`, `viewing.time`, `viewing.date`, `agent.name`, `agent.phone`. An unknown or empty field renders as `''` and is reported in `missing`.

### `settings` (keyPath `key`, no indexes)

Records are `{key, value}`, one per setting. `getSettings` returns `DEFAULT_SETTINGS` merged with the stored records.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `agentName` | string | `''` | `{{agent.name}}` |
| `agentPhone` | string | `''` | `{{agent.phone}}` |
| `matchTolerancePct` | number | `10` | % above `budgetMax` still allowed in matching |
| `defaultViewingMinutes` | number | `30` | default `durationMin` |
| `staleDays` | number | `14` | stale-listing threshold |
| `viewingReminderMinutes` | number | `60` | lead time for the viewing notification |
| `autoLockMinutes` | number | `5` | inactivity lock (UI options 1, 5, 15 or 30) |
| `notificationsEnabled` | boolean | `false` | reminder loop runs only if true and permission is granted |
| `backupReminderDays` | number | `7` | backup is due after this many days |
| `lastBackupAt` | ISO \| null | `null` | set by `exportBackup` |
| `notifiedKeys` | string[] | `[]` | delivered reminder keys (`viewing:<id>`, `followups:<YYYY-MM-DD>`, `digest:<YYYY-MM-DD>`). Only the last 200 are kept. |
| `pinHash` | string \| null | `null` | 64 hex characters. `h0 = SHA-256(salt + ':' + pin)`, then re-hashed `iterations − 1` times. |
| `pinSalt` | string \| null | `null` | 32 hex characters (16 random bytes) |
| `pinIterations` | number | `1000` | |
| `templatesSeeded` | boolean | `false` | |
| `schemaVersion` | number | `1` | |

`services.updateSettings(db, patch)` **(code, extra to the spec)** writes any keys except the PIN keys. PIN keys are written only by `setPin` and `clearPin`, which require the current PIN when one is set.

---

## Relationships

```mermaid
erDiagram
    LEADS ||--o{ VIEWINGS : "leadId"
    LISTINGS ||--o{ VIEWINGS : "listingId"
    LEADS ||--o{ FOLLOWUPS : "leadId (optional)"
    LISTINGS ||--o{ FOLLOWUPS : "listingId (optional)"
    VIEWINGS ||--o| FOLLOWUPS : "viewingId / viewing.followupId"
    VIEWINGS ||--o| VIEWINGS : "rescheduledFromId / rescheduledToId"
    LEADS ||--o{ ACTIVITIES : "leadId (optional)"
    LISTINGS ||--o{ ACTIVITIES : "listingId (optional)"
    VIEWINGS ||--o{ ACTIVITIES : "viewingId (optional)"
    TEMPLATES ||..o{ ACTIVITIES : "meta.templateId (whatsapp)"

    LEADS {
        string id PK
        string name
        string phoneNorm
        string emailNorm
        string intent
        string stage
        string temperature
        bool consentGiven
    }
    LISTINGS {
        string id PK
        string address
        string listingType
        number price
        int bedrooms
        string status
    }
    VIEWINGS {
        string id PK
        string leadId FK
        string listingId FK
        string startAt
        string outcome
        string followupId FK
    }
    FOLLOWUPS {
        string id PK
        string leadId FK
        string listingId FK
        string viewingId FK
        string dueAt
        string status
        string source
    }
    ACTIVITIES {
        string id PK
        string leadId FK
        string listingId FK
        string viewingId FK
        string type
        string at
    }
    TEMPLATES {
        string id PK
        string name
        string body
    }
    SETTINGS {
        string key PK
        any value
    }
```

These links are plain id strings. IndexedDB does not enforce them. Readers must handle a missing target: `buildDashboard` returns `lead` or `listing` as `null`, and summaries use `(deleted listing)`.

Cascade rules (each one is a single transaction and logs nothing):

| Operation | Deletes |
|---|---|
| `deleteLeadFully(id)` | the lead, plus **every** viewing, follow-up and activity with `leadId = id` |
| `deleteListing(id)` | the listing, plus **every** viewing with `listingId = id` (including viewings linked to leads), plus follow-ups and activities with `listingId = id` **and no `leadId`**. Lead-linked follow-ups and activities stay on the lead's timeline. |
| `eraseAllData()` | clears every store, including settings and the PIN |

---

## Backup JSON format

Created by `exportBackup` and saved as `agent-crm-backup-YYYY-MM-DD.json` (local date):

```json
{
  "app": "sg-agent-crm",
  "schemaVersion": 1,
  "exportedAt": "2026-12-10T02:15:00.000Z",
  "counts": { "listings": 12, "leads": 40, "viewings": 25, "followups": 18,
              "activities": 310, "templates": 5, "settings": 9 },
  "stores": {
    "listings":   [ { "id": "…", "address": "…", "photos": [ { "id": "…", "dataUrl": "data:image/jpeg;base64,…", "w": 1280, "h": 960, "bytes": 210000 } ], "…": "…" } ],
    "leads":      [ … ],
    "viewings":   [ … ],
    "followups":  [ … ],
    "activities": [ … ],
    "templates":  [ … ],
    "settings":   [ { "key": "agentName", "value": "Jason Tan" }, … ]
  }
}
```

- `stores` holds every record of every store, exactly as stored, including photos as data URLs and the PIN hash and salt in `settings`.
- Only settings that have been written are present. Defaults are not exported.
- Export then sets `settings.lastBackupAt = exportedAt`. That value is *not* inside the file, because it is written after the read.

`validateBackup` checks:

- `app === 'sg-agent-crm'`
- `schemaVersion` is an integer from 1 up to `DB_VERSION`
- `stores` is an object
- each known store that is present is an array of objects with a non-empty string key (`id`, or `key` for settings)

A missing store is treated as empty, and unknown stores are ignored **(code)**.

`importBackup(db, obj, {mode})`, in one transaction:

- `replace` (default): clears every store, then puts every record.
- `merge`: puts every record (upsert by `id` or `key`). Records that are not in the file are kept.
- In both modes, the file's `pinHash`, `pinSalt`, `pinIterations` and `notifiedKeys` are skipped, and this device's current values are written back.

---

## CSV column mapping

CSV files follow RFC 4180:

- Quoted fields, `""` escapes, and commas or newlines inside quotes are supported. CRLF, LF and CR line endings are accepted, and a BOM is stripped.
- Export uses CRLF line endings, with no trailing newline.
- Cells that start with `=` or `@` are prefixed with `'` (formula-injection guard).
- Header matching is case-insensitive and ignores spaces, `_` and `-` (for example `Budget Min` → `budgetMin`) **(code; the spec only says case-insensitive)**.
- Unknown columns are ignored, and blank rows are skipped.
- If a required column is missing, the code reports a single error with `row: 0` **(code)**.
- Row numbers in errors are 1-based data rows (the header is row 0).

### Leads (`LEAD_CSV_COLUMNS`)

| Column | Field | Import parsing | Export format |
|---|---|---|---|
| `name` | `name` | **required** | as stored |
| `phone` | `phone` | normalised; invalid → row error | as entered |
| `email` | `email` | invalid → row error | as entered |
| `source` | `source` | case-insensitive `LEAD_SOURCES` | value |
| `intent` | `intent` | case-insensitive; blank → `Buy` | value |
| `budgetMin` | `budgetMin` | `parseMoney` (`S$1,200,000`, `1.2m`, `3.5k`) | plain number |
| `budgetMax` | `budgetMax` | `parseMoney` | plain number |
| `minBedrooms` | `minBedrooms` | integer | number |
| `propertyTypes` | `propertyTypes` | split on `;`, `,` or `\|`; each one case-insensitive | joined with `;` |
| `temperature` | `temperature` | case-insensitive; blank → `Warm` | value |
| `stage` | `stage` | case-insensitive; blank → `New`. `Lost` needs `lostReason`. | value |
| `lostReason` | `lostReason` | kept only when stage is `Lost` | text |
| `remarks` | `remarks` | text | text |
| `consentGiven` | `consentGiven` | `yes`/`y`/`true`/`1` → true, anything else → false | `yes` / `no` |
| `consentDate` | `consentDate` | `YYYY-MM-DD`; required if consent | as stored |
| `consentMethod` | `consentMethod` | case-insensitive `CONSENT_METHODS`; required if consent | value |
| `createdAt` | `createdAt` | any parseable date; invalid → ignored (now) | ISO |

Not in the CSV: `id`, `phoneNorm`/`emailNorm` (re-derived), `consentNotes`, `stageHistory`, `stageChangedAt`, `lastActivityAt`, `updatedAt`. An imported lead gets a fresh `id` and a one-entry `stageHistory` at `createdAt`.

Duplicates on import (default `skipDuplicates: true`): a row whose `phoneNorm` or `emailNorm` matches an existing lead, **or an earlier imported row in the same file**, is skipped. It is reported as `{row, reason: 'Duplicate of <name> (phone)'}`. When both match, the reason says `(phone, email)` **(code)**. The import result is `{imported, skipped: [{row, reason}], errors: [{row, message}]}`.

### Listings (`LISTING_CSV_COLUMNS`)

| Column | Field | Import parsing | Export format |
|---|---|---|---|
| `address` | `address` | **required** | text |
| `unit` | `unit` | text | text |
| `postalCode` | `postalCode` | 6 digits | text |
| `listingType` | `listingType` | **required**; case-insensitive `Sale`/`Rent` | value |
| `price` | `price` | **required**; `parseMoney` | plain number |
| `bedrooms` | `bedrooms` | **required**; integer | number |
| `bathrooms` | `bathrooms` | integer | number |
| `propertyType` | `propertyType` | case-insensitive `PROPERTY_TYPES` | value |
| `sizeSqft` | `sizeSqft` | number | number |
| `tenure` | `tenure` | case-insensitive `TENURES` | value |
| `ownerName` | `ownerName` | text | text |
| `ownerPhone` | `ownerPhone` | text (normalised into `ownerPhoneNorm` if valid; an invalid value is not an error) | as entered |
| `status` | `status` | case-insensitive; blank → `Available`; Sold/Rented must fit the listing type | value |
| `description` | `description` | text | text |
| `createdAt` | `createdAt` | any parseable date; invalid → ignored | ISO |

Not in the CSV: `id`, `ownerPhoneNorm`, `statusHistory`, `photos`, `lastActivityAt`, `updatedAt`. Listings are never de-duplicated on import.

Exports are sorted by `createdAt` ascending.
