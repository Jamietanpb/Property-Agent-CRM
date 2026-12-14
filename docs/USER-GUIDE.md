# Agent CRM — User Guide

This guide is for property agents who use Agent CRM day to day. It covers everyday tasks step by step. You don't need any technical knowledge.

Agent CRM keeps your listings, leads, viewings and follow-ups in one place on your phone or computer. It works without internet, and your data never leaves your device.

> **Important:** your data lives only on the device and browser where you enter it. Your phone and your laptop do **not** share data automatically. See [Moving data between devices](#backup-and-restore-moving-data-between-devices).

---

## Contents

1. [Getting around](#getting-around)
2. [First-time setup](#first-time-setup)
3. [Your daily routine: the dashboard](#your-daily-routine-the-dashboard)
4. [Listings](#listings)
5. [Leads](#leads)
6. [Matching leads and listings](#matching-leads-and-listings)
7. [The pipeline board](#the-pipeline-board)
8. [Viewings](#viewings)
9. [Recording viewing outcomes and feedback](#recording-viewing-outcomes-and-feedback)
10. [Follow-ups](#follow-ups)
11. [Calling and WhatsApp, with templates](#calling-and-whatsapp-with-templates)
12. [Search, filter and sort](#search-filter-and-sort)
13. [CSV import and export](#csv-import-and-export)
14. [Backup and restore (moving data between devices)](#backup-and-restore-moving-data-between-devices)
15. [Deleting a lead on a PDPA request](#deleting-a-lead-on-a-pdpa-request)
16. [Tips](#tips)

---

## Getting around

- **On a phone**, the tab bar at the bottom has **Home**, **Leads**, **Listings**, **Pipeline** and **More**. **More** opens **Viewings**, **Templates** and **Settings**.
- **On a computer** (a window 900px wide or more), all seven sections are in the menu on the left.
- **Home** is your dashboard. Its **+** button lets you quickly add a **New lead**, **New listing** or **New viewing**.
- The back arrow at the top left returns you to the previous screen.

---

## First-time setup

Open **Settings** (on a phone: **More → Settings**).

### 1. Your name and phone

Under **Profile**, enter your **name** and **mobile number**. Message templates use them for `{{agent.name}}` and `{{agent.phone}}`. For example, "Hi Mei, this is *Jason Tan*…".

### 2. Set a PIN (recommended)

Under **Security**, tap **Set PIN** and choose 4 to 8 digits.

- The app then asks for the PIN every time you open it.
- It also locks itself after a few minutes with no taps or typing. The default is 5 minutes, and you can choose 1, 5, 15 or 30.
- **Lock now** locks the app straight away, which is handy before you hand your phone to a client.
- After 5 wrong PINs in a row, you must wait 30 seconds before trying again.
- To change or remove the PIN, you must enter the current one.

**Please understand what the PIN does.** It is a *privacy screen* that stops someone casually looking through your clients. It does **not** encrypt your data. A technically skilled person with access to your unlocked computer's browser could still read it.

**If you forget your PIN,** tap **Forgot PIN?** on the lock screen. The only way back in is to **erase all data** in this browser (you must type `DELETE` to confirm). That is one more reason to keep backups.

### 3. Turn on notifications

Under **Notifications**, tap **Enable** and allow notifications when your browser asks. Use **Send test** to check that they work.

Please know the limits. Agent CRM has no server, so **reminders only appear while the app is open, or when you next open it.** While it is open, it checks every minute and whenever you switch back to it. The app sends:

- a reminder before each viewing (60 minutes before by default)
- one alert per day if any follow-ups are due or overdue
- one daily summary on the first open of the day

On iPhone, notifications only work when the app is **added to your Home Screen** (iOS 16.4 or later). Because of these limits, **make the dashboard your first stop each morning.**

### 4. Check the rules (optional)

Under **Rules** you can adjust:

| Setting | Default | What it does |
|---|---|---|
| Match tolerance | 10% | How far above a lead's maximum budget a listing can be and still match |
| Stale after | 14 days | A listing with no activity for this long is flagged as stale |
| Default viewing length | 30 min | Used for new viewings and the double-booking check |
| Viewing reminder | 60 min | How long before a viewing the reminder fires |

### 5. Install the app

For the best experience, install Agent CRM like a normal app. On iPhone, use Safari: **Share → Add to Home Screen**. On Android, use Chrome: **Install app**. It then opens full-screen and works offline.

---

## Your daily routine: the dashboard

Open **Home** each morning. From top to bottom:

1. **Digest**: one line that sums up your day, for example
   *"2 viewings today · 3 follow-ups due (1 overdue) · 1 stale listing"*.
   If nothing needs attention, it says *"All clear today"*.
2. **Today's viewings**: each viewing with its time, client, address and status, plus **Call** and **WhatsApp** buttons. If a viewing is still marked Scheduled, you also see **Record outcome**.
3. **Needs outcome**: past viewings you haven't updated yet (from any day). Tap one to record what happened.
4. **Follow-ups due**: overdue items first, with a red **Overdue · 3d** badge, then today's. Each one has:
   - **Done**, to tick it off
   - **Snooze**, to push it to +1 day or +3 days, or pick a date
   - **Call** and **WhatsApp**
5. **Stale listings**: Available or Under offer listings with no activity for 14 days or more, oldest first, showing how many days. Logging *anything* on a listing (a note, an edit, a viewing) clears the flag.
6. **Backup reminder**: appears if you have never backed up, or if your last backup was 7 or more days ago.

**A good routine:** clear "Needs outcome" first, then work through the follow-ups, then glance at stale listings and send the owner an update or refresh the listing.

---

## Listings

### Adding a listing

Go to **Listings → New listing**, or use **+ → New listing** on Home.

| Field | Required? | Notes |
|---|---|---|
| Address | Yes | For example "123 Tampines St 11" |
| Unit | No | For example "#08-123" |
| Postal code | No | Must be 6 digits if you fill it in |
| Type | Yes | **Sale** or **Rent** |
| Price | Yes | For Sale, the asking price. For Rent, the label changes to **Monthly rent (S$)**. You can type `1.2m`, `S$1,200,000` or `3.5k`. |
| Bedrooms | Yes | 0 to 20. Use 0 for a studio. |
| Bathrooms | No | |
| Property type | No | HDB, Condo, Landed or Commercial. Fill it in, because leads with a property-type preference only match listings that have one. |
| Size (sqft) | No | |
| Tenure | No | Freehold, 99-year, 999-year or NA |
| Owner name and phone | No | Lets you call or WhatsApp the owner from the listing |
| Description | No | |

**Sale vs Rent matters.** Buyers (intent *Buy*) only match **Sale** listings, and tenants (intent *Rent*) only match **Rent** listings. For rentals, the price is always the **monthly** rent.

### Photos

Tap the photo button to take pictures or choose them from your gallery. You can add up to **8 photos** per listing. They are automatically shrunk to save space on your phone. You can remove a photo from the listing's edit screen. Adding and removing photos is recorded on the timeline.

### Status

On the listing's page, use the **status** selector:

- **Available**: on the market
- **Under offer**: still shows up in matches, with a warning
- **Sold**: only for **Sale** listings
- **Rented**: only for **Rent** listings

Each change is time-stamped in the **status history** and on the timeline. You can move back to Available at any time, for example if a deal falls through.

### The listing page

The listing page shows the photos (swipe through them), key facts, the owner with **Call** and **WhatsApp** buttons, the status and its history, viewings, **Matching leads**, and the **timeline**. You can also **Log note**, **Edit** or **Delete** the listing here.

Deleting a listing also removes its viewings, plus any follow-ups and timeline entries that belong *only* to that listing. Follow-ups and timeline entries that are also linked to a lead stay on the lead.

---

## Leads

### Adding a lead

Go to **Leads → New lead**, or use **+ → New lead** on Home.

| Field | Required? | Notes |
|---|---|---|
| Name | Yes | |
| Phone | No | Any common format works: `9123 4567`, `+65 9123-4567`, `6591234567`. Singapore numbers starting with 3, 6, 8 or 9 get `+65` added automatically. For a foreign number, start with `+` and the country code, for example `+44 7700 900123`. |
| Email | No | Must look like a real email if you fill it in |
| Source | No | Referral, PropertyGuru, 99.co, EdgeProp, Facebook, Instagram, TikTok, Walk-in, Signboard, Cold call, Door Knock Lead, Website or Other |
| Intent | Yes | **Buy** or **Rent** (default Buy) |
| Budget min and max | No | Rent budgets are **monthly**. The max must not be lower than the min. You can type `1.2m` or `3.5k`. |
| Min bedrooms | No | |
| Property types | No | Tick any of HDB, Condo, Landed, Commercial. Leave all unticked for "any". |
| Temperature | Yes | **Hot**, **Warm** (default) or **Cold**: how keen the lead is |
| Remarks | No | The **latest status or action** on the lead, for example "Called, no answer" or "WhatsApped 14 Dec, viewing Sat". Shown on the Leads list. |
| Consent | No | See PDPA below |

New leads start in the **New** stage.

### Remarks: the lead's latest status

The Leads list has a **Remarks** column (on a phone it is a line under each lead) showing the latest status or action on that lead, with the date it was last changed.

- **Click or tap the remarks** on the Leads list to edit them in place. Press **Enter** (or click elsewhere) to save, or **Escape** to cancel. This does not open the lead.
- You can also edit them in the lead's **Edit** form, and see them with their date under the lead's details.
- Each change is recorded on the lead's timeline, so earlier remarks are not lost.
- Search on the Leads list also looks in remarks, so typing `no answer` finds every lead whose remarks say so.

### Set the same remarks on many leads

After you message a group of leads, you can update all their remarks at once:

1. On the **Leads** list, tap **Select**. Each lead gets a tick box. Tap the rows (or tick the boxes) of the leads you want, or tap **Select all N shown** to take every lead the current search and filters show.
2. Tap **Set remarks**, type the remarks (for example `WhatsApped Resale Essentials 14 Dec`) and tap **Save**.
3. If some of the chosen leads already have remarks, you choose to **replace** them (the default, since Remarks is the latest status) or to **keep** them and only fill leads with none. Old remarks stay on each lead's timeline either way.
4. Tick **Also log a WhatsApp sent** if you messaged them outside the app. Each lead then gets a WhatsApp entry on its timeline, counts as contacted today, and moves from New to Contacted.

**From a link.** A link like `…/#/leads?select=6591234567,6598765432&remark=WhatsApped%20Resale%20Essentials&wa=Resale%20Essentials` opens the Leads list with those numbers already ticked, the remarks filled in and the WhatsApp log ticked. Numbers can be in any format, separated by commas. If a number is not one of your leads, the app tells you how many were not found.

### Temperature

Temperature is your own read of how serious the lead is. Hot leads are listed first on the pipeline board, and they get a few extra points in matching.

### PDPA consent

Tick **Consent given** when the client has agreed to be contacted and to have their details kept. Two more fields are then **required**:

- **Consent date**
- **Consent method**: Verbal, WhatsApp, Email, Written form or Other

There is also an optional **Consent notes** field (for example, "Agreed on call, follow-up WhatsApp sent").

If you later untick **Consent given**, the consent date, method and notes are cleared when you save.

On the Leads list, the **No consent** filter shows every lead you still need to get consent from.

### Duplicate warning

If the phone number or email you enter already belongs to another lead, the app stops and shows a **duplicate warning** listing the matching leads. Names are never used for this check.

- Tap **Open** to view the existing lead instead (usually the right choice).
- Tap **Save anyway** if it really is a different person, for example a husband and wife sharing an email.

The check runs when you add a lead, and when you change an existing lead's phone or email.

### The lead page

At the top you see the name, stage, temperature, intent and budget. The action bar has:

- **Call**: rings the lead and logs the call
- **WhatsApp**: opens the template picker (see [Calling and WhatsApp](#calling-and-whatsapp-with-templates))
- **Log note**: a quick note on the timeline
- **Schedule viewing**
- **Add follow-up**
- **Edit**
- **Move to**: changes the pipeline stage

Below that are the lead's details (including consent), open follow-ups, viewings, **Matching listings**, and the **timeline** of everything that has happened with this lead.

---

## Matching leads and listings

Agent CRM suggests suitable listings for each lead (on the lead page) and suitable leads for each listing (on the listing page).

**A listing matches a lead only if all of these are true:**

1. The lead is still active (not Won or Lost).
2. The listing is **Available** or **Under offer**.
3. Intent fits: Buy leads match Sale listings, and Rent leads match Rent listings.
4. The price is within budget. It can be up to **10% over** the lead's maximum (the tolerance is set in Settings), and it must not be below the lead's minimum.
5. The listing has at least the lead's minimum bedrooms.
6. If the lead ticked property types, the listing's type is one of them.

Each match gets a **score out of 100** and reasons such as *"Within budget"*, *"Over budget by 4% (within 10% tolerance)"*, *"3 bedrooms (wants 3+)"* and *"Condo matches preference"*. Higher scores mean a better fit:

- Listings within budget score more than ones slightly over.
- An exact bedroom fit (or one extra) scores more than a much bigger unit.
- **Available** listings score more than **Under offer** ones.
- **Hot** leads get a small boost.

From a match you can **Schedule viewing**, or **WhatsApp** the lead using the **"New listing match"** template, which fills in the address, bedrooms and price for you.

---

## The pipeline board

Open **Pipeline**. It has six columns, each with a count:

**New → Contacted → Viewing → Offer → Won | Lost**

- On a phone, swipe left and right to move between columns.
- Within each column, Hot leads come first, then Warm, then Cold.
- Each card shows the name, a temperature dot, the budget and the next follow-up date. Tap a card to open the lead.

**Moving a lead:** use the **Move to** selector on the card (or on the lead page). On a computer, you can also drag the card to another column. Any stage can move to any other stage.

**Automatic moves.** The app saves you some clicks, and it only ever moves leads forward:

- Calling or WhatsApp-ing a **New** lead moves it to **Contacted**.
- Scheduling a viewing for a **New** or **Contacted** lead moves it to **Viewing**.
- Offer, Won and Lost are always your decision.

**Lost needs a reason.** When you move a lead to Lost, you must choose why:

- Budget mismatch
- Bought/rented elsewhere
- Not responsive
- Changed plans
- Financing issue
- Other (type your own reason)

Then tap **Mark as Lost**. The reason is shown on the lead and in its timeline, for example *"Stage: Viewing → Lost — Budget mismatch"*. If the lead comes back, just move it to another stage, and the lost reason is cleared.

The **Show Won/Lost** toggle hides or shows the last two columns.

---

## Viewings

### Scheduling a viewing

Use **Schedule viewing** from a lead, a listing or a match, or **Viewings → New viewing**, or **+ → New viewing**. The lead and listing are filled in for you when you start from one of them.

Choose the **date**, **time** and **duration** (30 minutes by default), and add **notes** if you like. After saving, the app offers to **send a confirmation via WhatsApp** using the "Viewing confirmation" template.

### Double-booking warning

You can only be in one place at a time, so the app checks *all* your scheduled viewings, for every lead and listing. If the new viewing overlaps another, you see a **warning** that lists the clashing viewing(s), with two choices:

- **Change time**: go back and pick another slot
- **Save anyway**: keep it (for example, two parties viewing the same unit together)

A viewing that starts exactly when another ends (3:00–3:30 and then 3:30) is **not** a clash.

### The Viewings screen

It has three tabs:

- **Upcoming** (the default)
- **Needs outcome**: past viewings still marked Scheduled
- **Past**

---

## Recording viewing outcomes and feedback

Open the viewing (from the dashboard or the Viewings screen). While it is **Scheduled**, you see four buttons:

| Button | What happens |
|---|---|
| **Done** | Marks it done and opens the **feedback form** |
| **No-show** | Marks it as a no-show and **automatically creates a follow-up** for tomorrow at 9:00 am: "Follow up no-show: *address*" |
| **Reschedule** | Pick a new date and time. The old viewing is marked Rescheduled and a new, linked viewing is created. The double-booking check runs again. |
| **Cancel** | Marks it cancelled |

If you pressed the wrong one, you can switch between **Done** and **No-show**. Other outcomes can't be changed once set.

### Feedback (this creates your follow-up)

After a viewing, fill in the feedback form:

- **Rating**: 1 to 5 stars (required). How did the client like it?
- **Objections**: for example "West-facing, too far from MRT"
- **Next action** (required): for example "Send floor plan"
- **Next action date** (required, defaults to 2 days later) and **time** (defaults to 9:00 am)
- **Notes**: anything else worth remembering

When you save, the app:

- marks the viewing **Done** (if it was still Scheduled)
- **creates a follow-up** with your next action and due date, linked to the lead, listing and viewing
- records the feedback on the timeline, for example *"Feedback ★4: Send floor plan (due Sat, 12 Dec 2026)"*

If you edit the feedback later, the same follow-up is updated rather than a second one being created. (If that follow-up was already ticked done, a new one is created.)

---

## Follow-ups

Follow-ups are your to-do list for clients and listings. You can create them:

- by hand, with **Add follow-up** on a lead or listing (enter a title, a date and an optional time; the time defaults to 9:00 am)
- automatically, from viewing feedback
- automatically, from a no-show

A follow-up is:

- **Overdue** if its date is *before today*. It shows in red on the dashboard, for example "Overdue · 3d".
- **Due today** if its date is today, at any time of day.
- **Upcoming** if its date is after today.

Tap **Done** when you have finished it, or **Snooze** to move it to a later date. Both are recorded on the timeline.

---

## Calling and WhatsApp, with templates

### Calling

Tap **Call** (the phone icon) on a lead, a viewing, a follow-up or a listing owner. Your phone's dialler opens with the number ready, and the call is logged on the timeline. Calling a **New** lead moves it to **Contacted**.

### WhatsApp

Tap **WhatsApp** (the chat icon). A window opens:

1. **Choose a template**, or **Blank message**.
2. Check the **preview**. The merge fields are already filled in, and you can still edit the text.
3. If any field couldn't be filled (for example, the lead has no budget), the app lists the **missing fields** so you can fix the wording.
4. Tap **Send**. WhatsApp opens with the message ready, and you just press send in WhatsApp.

The WhatsApp is logged on the timeline. WhatsApp-ing a **New** lead moves it to **Contacted**.

### Starter templates

These five are created the first time you open the app. You can edit or delete them.

| Template | Text |
|---|---|
| Intro | Hi {{lead.firstName}}, this is {{agent.name}}. Thanks for your enquiry! What kind of property are you looking for, and what's your budget? |
| Viewing confirmation | Hi {{lead.firstName}}, confirming our viewing at {{listing.address}} on {{viewing.time}}. See you there! – {{agent.name}} |
| Viewing reminder | Hi {{lead.firstName}}, a reminder of our viewing at {{listing.address}} on {{viewing.time}}. – {{agent.name}} |
| Post-viewing follow-up | Hi {{lead.firstName}}, thanks for viewing {{listing.address}} today. Any thoughts? Happy to arrange a second viewing. – {{agent.name}} |
| New listing match | Hi {{lead.firstName}}, a new listing may suit you: {{listing.address}}, {{listing.bedrooms}}, {{listing.price}}. Keen to view? – {{agent.name}} |

### Writing your own templates

Go to **Templates** (on a phone: **More → Templates**). Give the template a name and write the message. Tap a field button to insert a merge field where your cursor is. The live preview shows the message with sample data.

**Merge fields you can use:**

| Field | Becomes | Example |
|---|---|---|
| `{{lead.name}}` | Lead's full name | Tan Mei Ling |
| `{{lead.firstName}}` | First word of the name | Tan |
| `{{lead.phone}}` | Lead's phone | +65 9123 4567 |
| `{{lead.email}}` | Lead's email | mei@example.com |
| `{{lead.budget}}` | Budget range | S$800,000 – S$1,000,000 (rent: S$3,000/mo – S$4,000/mo) |
| `{{listing.address}}` | Listing address | 123 Tampines St 11 |
| `{{listing.price}}` | Price | S$1,250,000 (rent: S$3,500/mo) |
| `{{listing.bedrooms}}` | Bedrooms | 3 beds (or "Studio", "1 bed") |
| `{{listing.type}}` | Sale or Rent | Sale |
| `{{listing.propertyType}}` | Property type | Condo |
| `{{listing.size}}` | Floor area | 1,200 sqft |
| `{{viewing.time}}` | Viewing date and time | Sat, 14 Dec 2026, 3:00 pm |
| `{{viewing.date}}` | Viewing date only | Sat, 14 Dec 2026 |
| `{{agent.name}}` | Your name (Settings → Profile) | Jason Tan |
| `{{agent.phone}}` | Your phone (Settings → Profile) | +65 8123 4567 |

Notes:

- `{{lead.firstName}}` is simply the first word of the name. For "Tan Mei Ling" that gives "Tan", so you may prefer to enter names the way you address the person.
- Spaces inside the braces are fine: `{{ lead.name }}` works too.
- A field with no value (for example, `{{viewing.time}}` when you're not messaging about a viewing, or `{{lead.budget}}` for a lead with no budget) becomes blank and is listed as missing in the preview.

---

## Search, filter and sort

### Leads

- **Search** by name, phone, email or remarks. Typing part of a number, such as `9123`, finds the lead whatever format the number was saved in.
- **Filter** by stage (including **Active**, meaning not Won or Lost), intent, temperature or source, or tick **No consent**.
- **Sort** by Recently updated, Name A–Z, Hottest first, Highest budget, Newest, or Least recently contacted.

### Listings

- **Search** by address, unit, postal code, owner name or description.
- **Filter** by status (the default is **active**, meaning Available and Under offer; you can also show all or one status), Sale or Rent, property type, minimum bedrooms, or **stale only**.
- **Sort** by last updated, price (low to high or high to low), bedrooms (most first), date created, or least recent activity.

Your search and filters are kept in the page address, so the Back button returns you to the same filtered list.

---

## CSV import and export

Use CSV to move leads or listings in or out of a spreadsheet (Excel, Google Sheets, Numbers). You find it in **Settings → CSV**.

### Exporting

Tap **Export leads CSV** or **Export listings CSV**. A file downloads with one row per record.

### Importing

Choose a `.csv` file in **Import leads CSV** or **Import listings CSV**. The first row must be the column headers. Header names are not case-sensitive, and spaces, underscores and hyphens are ignored, so `budgetMin`, `Budget Min` and `budget_min` all work. Unknown columns are ignored.

**Lead columns** (only `name` is required):

```
name, phone, email, source, intent, budgetMin, budgetMax, minBedrooms, propertyTypes,
temperature, stage, lostReason, remarks, consentGiven, consentDate, consentMethod, createdAt
```

**Listing columns** (`address`, `listingType`, `price` and `bedrooms` are required):

```
address, unit, postalCode, listingType, price, bedrooms, bathrooms, propertyType, sizeSqft,
tenure, ownerName, ownerPhone, status, description, createdAt
```

Tips for the spreadsheet:

- Choices such as source, intent, temperature, stage, property type, tenure and status are not case-sensitive (`condo` works for `Condo`), but they must be one of the app's options.
- Put several property types in one cell separated by semicolons: `Condo;HDB`.
- For consent, `yes`, `y`, `true` or `1` all mean yes. If consent is yes, `consentDate` (written as `YYYY-MM-DD`) and `consentMethod` are needed.
- Money can be written as `1200000`, `S$1,200,000`, `1.2m` or `3.5k`.
- A lead with stage `Lost` needs a `lostReason`.
- `createdAt` (a date) is optional. If it is filled in, the record keeps that original date.

**After an import**, you see a summary such as *"2 imported, 1 skipped, 1 error"*:

- **Skipped** rows are leads whose phone or email matches an existing lead *or an earlier row in the same file*, for example "Duplicate of Tan Mei Ling (phone)".
- **Errors** list the row number and the problem, for example a missing name or an invalid phone. Fix those rows and import just them again.

Every imported record gets an "Imported from CSV" entry on its timeline.

**CSV is not a full backup.** It does not include photos, viewings, follow-ups, timelines, templates, settings, consent notes or stage history. Use **Backup** for that.

---

## Backup and restore (moving data between devices)

Your data is stored only on this device, in this browser. If you clear your browser data, lose your phone or uninstall the app, the data is gone unless you have a backup.

### Make a backup

Go to **Settings → Backup → Export backup**. A file such as `agent-crm-backup-2026-12-10.json` downloads. It contains **everything**: listings (with photos), leads, viewings, follow-ups, the timeline, templates and settings.

Save the file somewhere safe, such as your own cloud drive or email. Remember that it contains your clients' personal data, so treat it with the same care as any client records under the PDPA.

The dashboard reminds you when you haven't backed up for 7 days. Settings shows the date of your last backup.

### Restore a backup

Go to **Settings → Backup**, choose the backup file, pick a mode and confirm.

- **Replace** (the default): wipes everything currently in the app on this device, then loads the backup. Use it to set up a new phone, or to copy your laptop's data onto your phone.
- **Merge**: adds the backup's records and overwrites records with the same identity, keeping anything else already on this device.

A restore never changes this device's **PIN**.

### Moving to a new phone (or between phone and laptop)

1. On the old device: **Export backup**.
2. Send the file to the new device, for example by AirDrop, email to yourself, or a cloud drive.
3. On the new device: open Agent CRM, then go to **Settings → Backup**, choose the file, select **Replace** and confirm.

There is no automatic sync, so if you use two devices, decide which one is your "main" device and copy from it regularly.

---

## Deleting a lead on a PDPA request

If a client asks you to delete their personal data:

1. Open the lead.
2. Scroll to the **Danger zone** at the bottom and tap **Delete lead**.
3. Type the lead's **name** exactly (or `DELETE`) to confirm.

This permanently removes the lead **and** all of their viewings, follow-ups and timeline entries, all in one go. Nothing about the lead is kept, not even a "deleted" note.

Remember that older **backup files** and **CSV exports** you saved earlier may still contain the person's data. Delete or replace those too.

---

## Tips

- **Start each day on Home.** Notifications only work while the app is open, so the dashboard digest is your most reliable reminder.
- **Always record the outcome of a viewing.** Feedback turns into a follow-up, so nothing slips through.
- **Log a quick note** whenever you speak to an owner or client. It keeps the timeline complete and stops listings being flagged as stale.
- **Fill in the property type and bedrooms** on every listing, and the budget and intent on every lead, so matching works well.
- **Use temperature honestly.** Hot leads rise to the top of each pipeline column.
- **Get consent recorded early.** Use the **No consent** filter regularly.
- **Back up weekly**, and before changing phones or clearing your browser.
- **Hand your phone to a client?** Tap **Lock now** in Settings first.
- **Type money the easy way**: `1.2m`, `850k` or `3.5k` all work in price and budget fields.
- **Wrong outcome?** You can switch a viewing between Done and No-show.
