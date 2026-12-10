# UI contract (package C → package D/E)

Binding addendum to SPEC.md §6 for the UI shell. Paths are relative to `app/js/ui/`.

## 1. View modules (`views/*.js`)

```js
// optional: default topbar title, set by the router BEFORE render() is called
export const title = 'Leads';

// required
export async function render(root, { params, query }) {
  // root   = the <main id="app"> element, already emptied by the router
  // params = route params, e.g. { id: 'abc' } for '#/leads/:id'; {} when none
  // query  = object of the hash query string, values are strings, e.g. { stage: 'New', q: 'tan' }
  // may call setTitle(...) to override the title/actions
  return () => { /* optional cleanup: remove listeners, timers, on() subscriptions */ };
}
```

Route table (registered in `app.js`, first match wins, in this order):

| Hash | Module | params |
|---|---|---|
| `#/` | `views/dashboard.js` | – |
| `#/leads` | `views/leads.js` | – |
| `#/leads/new` | `views/lead-form.js` | `{}` (create) |
| `#/leads/:id/edit` | `views/lead-form.js` | `{ id }` (edit) |
| `#/leads/:id` | `views/lead-detail.js` | `{ id }` |
| `#/listings` | `views/listings.js` | – |
| `#/listings/new` | `views/listing-form.js` | `{}` |
| `#/listings/:id/edit` | `views/listing-form.js` | `{ id }` |
| `#/listings/:id` | `views/listing-detail.js` | `{ id }` |
| `#/pipeline` | `views/pipeline.js` | – |
| `#/viewings` | `views/viewings.js` | – |
| `#/viewings/new` | `views/viewing-form.js` | `{}` (query `leadId`, `listingId`) |
| `#/viewings/:id` | `views/viewing-detail.js` | `{ id }` |
| `#/templates` | `views/templates.js` | – |
| `#/settings` | `views/settings.js` | – |
| `#/more` | `views/more.js` | – |

Rules for views:
- Get the DB with `getDB()` from `../state.js`; import services as `import * as services from '../../core/services.js'`.
- The router does **not** re-render on data changes. A view that shows data and wants live updates does
  `const off = on('data-changed', () => refresh());` and returns `off` (or calls it) in its cleanup.
  `refresh()` (router.js) re-renders the current route without scrolling to top.
- After a write, either re-render yourself, call `refresh()`, or `navigate(...)`. `contact.js` and `notify.js`
  emit `'data-changed'` after their own writes (call / WhatsApp logging).
- A missing record (`Not found`) → render an `.empty` block with a link back; do not throw.
- Errors thrown from `render` are caught by the router and shown as an error block (plus `console.error`).
- Query-string state: `setQuery({ q: 'tan', stage: null })` replaces the hash query (null/''/undefined/false removes a key)
  **without** re-rendering and without adding history.
- Never assign `innerHTML` with any data. Build DOM with `h()`.
- Give forms `novalidate` so `showErrors()` (not the browser bubble) shows validation errors; `required` on a control is fine for the `*` marker.

## 2. `router.js`
```js
route(pattern, loader)            // loader = () => import('./views/x.js')
start() -> Promise<void>          // resolves after the first route has rendered
navigate(hash, { replace = false } = {})   // e.g. navigate('#/leads/' + id); replace uses replaceState and renders
parseHash(hash = location.hash) -> { path, params: {}, query }   // '#/leads?stage=New' -> { path:'/leads', params:{}, query:{stage:'New'} }
setQuery(patch)                   // see above
refresh() -> Promise<void>        // re-render current route (keeps scroll position)
currentRoute() -> { path, params, query, pattern }
```
On each route change: previous cleanup → close any open modal → empty `#app` → `setTitle(mod.title || 'Agent CRM')`
with an automatic back button for nested routes (`/leads/:id`, `/listings/new`, …) → `render` → scroll to top.
Nav gets `aria-current="page"` on the matching item. On phone, `nav-more` also gets `aria-current="page"` for
`#/more`, `#/viewings*`, `#/templates`, `#/settings`. Nothing renders while the app is locked.

## 3. `dom.js`
```js
h(tag, attrs?, ...children) -> Element
//  attrs: class: string|string[] (falsy entries dropped); dataset: {k:v}; testid: 'x' -> data-testid="x";
//         style: string|object; on<Event>: fn (onClick -> 'click', onInput, onChange, onSubmit, onKeydown ...);
//         boolean true -> empty attribute, false/null/undefined -> omitted;
//         value / checked / selected / disabled / indeterminate are set as PROPERTIES (after children are appended,
//         so <select value> works); everything else via setAttribute.
//  children: strings/numbers -> text nodes; null/undefined/false skipped; arrays flattened; Nodes appended.
esc(str) -> string                  // HTML-escape (only for the rare case a string must be built)
qs(sel, root = document) ; qsa(sel, root = document) -> Element[]
setTitle(title, actions = [], { back } = {})
//  actions: array of Node | { label, icon?, href?, onClick?, testid?, variant? ('primary'|'ghost'|...) }
//  back: string hash | true (history back) | false (hide). Omitted -> router's default for the route.
clear(el)                            // remove all children
fmt                                  // object: every export of core/dates.js, core/format.js, core/phone.js
slug(str) -> 'under-offer'           // lowercase, non-alphanumerics -> '-'
icon(name, { size = 20, label } = {}) -> SVGElement   // aria-hidden unless label given
//  names: home users building columns calendar template settings more plus phone whatsapp edit trash x check
//         clock search note star alert chevron-right chevron-left back lock camera filter user upload download bell
chip(text, kind?)  -> <span class="chip chip--<kind> chip--<slug(text)>">
stageChip(stage) ; statusChip(status) ; tempChip(temperature) ; outcomeChip(outcome)
emptyState(message, action?: Node) -> <div class="empty">
debounce(fn, ms) -> fn
downloadFile(filename, text, mime = 'application/json') // Blob + <a download>
```

## 4. Components
### `components/modal.js`
```js
openModal({ title, body: Node, actions = [], testid = 'modal', onClose, dismissible = true }) -> { close, el }
//  actions: [{ label, variant = 'secondary'|'primary'|'danger'|'ghost', onClick, testid, disabled }]
//  onClick({ close, el }) may be async. The modal closes after it resolves UNLESS it returns false
//  (use `return false` to keep it open, e.g. to show a validation error). No onClick -> just closes.
//  Esc and backdrop click close (when dismissible). Focus is trapped; focus returns to the opener on close.
//  Phone: bottom sheet. Desktop: centred dialog. Root element: role="dialog" aria-modal="true" data-testid=<testid>.
confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false,
                typeToConfirm }) -> Promise<boolean>
//  typeToConfirm: string | string[] — confirm stays disabled until the input equals one of them (trimmed, case-sensitive).
//  testids: modal 'confirm-dialog', input 'confirm-input', buttons 'btn-confirm' / 'btn-confirm-cancel'.
closeAllModals()
```
### `components/toast.js`
`toast(message, { type = 'info', undo, ms = 3000 } = {})` → element `data-testid="toast"` (role=status). With `undo` an "Undo" button (`btn-undo`).

### `components/form.js`
```js
formValues(formEl) -> object
//  type=number / inputmode=decimal with data-type="number" -> Number (or null); checkbox alone -> boolean;
//  several checkboxes sharing a name -> array of checked values (or add data-group to force array);
//  radio -> checked value or null; '' -> null; strings are trimmed. Disabled controls are skipped.
//  Fields with data-type="money" are returned as raw strings (core parseMoney handles them).
showErrors(formEl, errors: {[name]: message})  // adds .field-error (data-testid="field-error-<name>") after the
//  control (or inside its .field wrapper), sets aria-invalid, focuses the first invalid control.
//  Errors whose name has no control are shown in a .form-error block at the top of the form.
clearErrors(formEl)
field({ label, name, type = 'text', value, required, hint, options, placeholder, attrs, testid }) -> <div class="field">
//  type: text|number|email|tel|date|time|textarea|select|checkbox|money
//  options (select): string[] | [{ value, label }]; add `{ value:'', label:'—' }` yourself for an empty choice.
//  checkbox -> <label class="check"><input type=checkbox> label</label> inside .field
//  money -> text input with inputmode="decimal" (value returned as string)
//  The control gets id 'f-<name>', name=<name>, and data-testid=testid if given.
checkboxGroup({ label, name, options, values = [] }) -> <fieldset class="field checkbox-group">
radioGroup({ label, name, options, value }) -> <fieldset class="field radio-group">
```
### `components/timeline.js`
`renderTimeline(activities) -> <ol class="timeline" data-testid="timeline">`; each item `.timeline-item[data-type]`
with icon, label (ACTIVITY_LABELS), summary, relative time, absolute time in `title`. Empty → `.empty` inside.

## 5. Other UI modules
### `contact.js`
```js
callLead(db, lead, { listingId, viewingId } = {})   // spec §6.5; sets location.href = tel:, logs 'call', emits data-changed
callNumber(db, { phone, leadId, listingId, summary })   // e.g. listing owner (logs on listing)
openWhatsApp(db, { lead, listing, viewing, phone, templateName }) -> Promise<boolean>   // true if sent
//  phone defaults to lead.phone (pass listing.ownerPhone for owners). templateName preselects a template
//  (e.g. 'New listing match'). Modal testid 'wa-modal'; select 'template-select' (first option "Blank message",
//  value ''); textarea 'wa-message'; missing-fields note 'wa-missing'; send button 'btn-send-whatsapp'.
//  Send: window.open(waLink(phone, text), '_blank') then logInteraction whatsapp with meta.templateId.
callButton(lead, { listingId, viewingId, label } = {}) -> <a class="btn btn-icon" href="tel:…" data-testid="btn-call">
whatsappButton({ lead, listing, viewing, phone, templateName, label }) -> <button data-testid="btn-whatsapp">
//  With `label` they render as text buttons (icon + label) instead of icon-only.
```
### `notify.js`
`notificationsSupported()`, `permissionState() -> 'unsupported'|'default'|'granted'|'denied'`,
`requestPermission() -> Promise<state>`, `startReminderLoop()`, `checkReminders() -> Promise<n shown>`,
`sendTestNotification() -> Promise<boolean>`. The settings view saves `notificationsEnabled` itself (via `services.updateSettings` or `setSettings`), then calls `refreshSettings()`.
### `lock.js`
`showLock() -> Promise<void>`, `installAutoLock()`, `lockNow()` (for `btn-lock-now`; no-op without a PIN),
`isLocked()`.
### `photos.js`
`compressImage(file, opts) -> Promise<{ id, dataUrl, w, h, bytes }>` (spec §6.5).
### `state.js`
```js
getDB() ; setDB(db) ; getSettingsCached() -> settings|null ; refreshSettings() -> Promise<settings>
emit(event, detail?) ; on(event, fn) -> off
// events: 'data-changed', 'settings-changed', 'update-available', 'locked', 'unlocked'
isLocked() ; setLocked(bool)
APP_VERSION                     // string shown on settings
updateAvailable() -> boolean ; applyUpdate()   // "Update available — reload"
```
Settings view: after `setSettings(...)` call `refreshSettings()` (emits 'settings-changed'; lock/notify react to it).

## 6. CSS vocabulary (`css/styles.css`)
Layout: `.page` (optional wrapper), `.stack` (vertical gap), `.cluster` (wrap row with gap), `.two-col` > `.col-main` + `.col-side`
(two columns ≥900px), `.grid-cards` (auto-fill cards), `.section` (card-like block) with `h2.section-title` and
optional `.section-head` (title + right-side actions), `.card`, `.muted`, `.small`, `.sr-only`, `.spacer`, `.count`.
Lists: `ul.list` > `li.row` (or `a.row` for a fully clickable row) with `.row-main` > `.row-title` + `.row-sub`,
`.row-meta` (right side), `.row-actions`; `.thumb` (64px image/placeholder) for listing rows.
Buttons: `.btn` + `.btn-primary|.btn-secondary|.btn-danger|.btn-ghost`, `.btn-sm`, `.btn-icon` (44×44), `.btn-block`;
`.action-bar` (wrapping button row), `.fab` (floating + button, above the tab bar) and `.fab-menu`.
Forms: `form.form`, `.field`, `.field-row` (side-by-side ≥ 600px), `.field-hint`, `.field-error`, `.form-error`,
`.check`, `.checkbox-group`, `.radio-group`, `.rating` (5 star radios), `.form-actions` (sticky on phone),
`.toolbar` (search + filters, wraps), `input.search`, `.filter-chips` > `button.filter-chip[aria-pressed]`.
Status: `.chip` (+ `chip--stage|status|temp|outcome` and `chip--<slug>` e.g. `chip--hot`, `chip--under-offer`,
`chip--no-show`), `.badge`, `.badge-danger`, `.badge-warn`, `.badge-ok`, `.is-overdue` (red badge style),
`.temp-dot.temp-dot--hot|warm|cold`, `.score` (match score pill).
Blocks: `.alert` + `.alert-warn|.alert-danger|.alert-info` (dup-warning, conflict-warning), `.empty`, `.digest`,
`.danger-zone`, `dl.kv` (key facts: dt/dd pairs), `.tabs` > `button.tab[aria-selected]`, `.menu-list` (more screen).
Pipeline: `.board` > `.kanban-column` > `.kanban-header` (+ `.count`) + `.kanban-cards` > `.lead-card`;
`.kanban-column.drag-over`. Photos: `.carousel` (scroll-snap) > `img`, `.photo-grid` > `.photo-item` + remove button.
Phone `.board` scrolls horizontally with snap, columns 85vw; desktop columns min 180px.

## 7. Notes for E (tests)
- `data-ready` on `<html>` becomes `'true'` after the first route renders. If a PIN is set, the lock screen shows first
  and `data-ready` stays `'false'` until unlock; `<html data-locked="true">` is set while locked.
- `window.__crm` exists only with `?e2e=1` and only after boot (i.e. after unlock if a PIN is set).
- Lock: `lock-screen`, `pin-input`, `btn-unlock`, `lock-error`; "Forgot PIN" `btn-forgot-pin` → confirm with `DELETE`.
