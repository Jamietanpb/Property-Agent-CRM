// Async orchestration (§5.16). The ONLY write path used by the UI.
// Every write builds its entity changes + activities + lastActivityAt bumps and commits them in ONE db.batch.
// Reads happen before the batch (no awaiting non-IDB promises inside an open transaction).
import { STORE_NAMES, getSettings, setSettings } from './db.js';
import { toISO, formatDate, formatDateTime } from './dates.js';
import { ValidationError, uid } from './models.js';
import * as models from './models.js';
import { findDuplicateLeads, dedupeRows } from './duplicates.js';
import { matchListingsForLead, matchLeadsForListing } from './matching.js';
import { moveStage, autoStageFor } from './pipeline.js';
import { applyOutcome, applyFeedback, findConflicts } from './viewings.js';
import { followupFromFeedback, followupForNoShow } from './followups.js';
import { makeActivity, summarizeChanges, sortTimeline } from './activity.js';
import { csvToLeadInputs, csvToListingInputs, leadsToCSV, listingsToCSV } from './csv.js';
import { DEFAULT_TEMPLATES } from './templates.js';
import { verifyPin, createPinRecord } from './auth.js';

// ---------- helpers ----------

const PIN_KEYS = ['pinHash', 'pinSalt', 'pinIterations'];
const MAX_PHOTOS = 8;

function notFound(store, id) {
  return new Error(`Not found: ${store} ${id}`);
}

async function mustGet(db, store, id) {
  const rec = id == null ? undefined : await db.get(store, id);
  if (!rec) throw notFound(store, id);
  return rec;
}

function nowOf(opts) {
  return opts && opts.now !== undefined && opts.now !== null ? opts.now : new Date();
}

function emptyToNull(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

function addressOf(listing) {
  return listing ? listing.address : '(deleted listing)';
}

/**
 * Collects writes for a single db.batch. Entity puts are tracked by store+id so that
 * lastActivityAt bumps mutate the very object being written (and returned to the caller).
 */
class Unit {
  constructor(db, now) {
    this.db = db;
    this.now = now;
    this.at = toISO(now);
    this.ops = [];
    this.entities = new Map(); // 'store:id' -> record (already in ops)
    this.activities = [];
  }

  put(store, record) {
    const k = `${store}:${record.id ?? record.key}`;
    if (this.entities.has(k)) {
      const op = this.ops.find((o) => o.type === 'put' && o.store === store && (o.value.id ?? o.value.key) === (record.id ?? record.key));
      op.value = record;
    } else {
      this.ops.push({ type: 'put', store, value: record });
    }
    this.entities.set(k, record);
    return record;
  }

  delete(store, key) {
    this.ops.push({ type: 'delete', store, key });
  }

  log({ type, leadId = null, listingId = null, viewingId = null, summary, meta = {} }) {
    const a = makeActivity({ type, leadId, listingId, viewingId, summary, meta }, this.now);
    this.activities.push(a);
    this.ops.push({ type: 'put', store: 'activities', value: a });
    return a;
  }

  async commit() {
    // §3.8: bump lastActivityAt on every referenced lead/listing, in the same transaction.
    for (const a of this.activities) {
      for (const [store, id] of [['leads', a.leadId], ['listings', a.listingId]]) {
        if (!id) continue;
        const k = `${store}:${id}`;
        let rec = this.entities.get(k);
        if (!rec) {
          const stored = await this.db.get(store, id);
          if (!stored) continue; // linked entity was deleted; nothing to bump
          rec = this.put(store, { ...stored });
        }
        rec.lastActivityAt = a.at;
      }
    }
    await this.db.batch(this.ops);
  }
}

// ---------- load / seed ----------

export async function loadAll(db) {
  const [leads, listings, viewings, followups, templates, settings] = await Promise.all([
    db.getAll('leads'),
    db.getAll('listings'),
    db.getAll('viewings'),
    db.getAll('followups'),
    db.getAll('templates'),
    getSettings(db),
  ]);
  return { leads, listings, viewings, followups, templates, settings };
}

export async function seedDefaults(db, opts = {}) {
  const now = nowOf(opts);
  const settings = await getSettings(db);
  if (settings.templatesSeeded) return;
  const u = new Unit(db, now);
  // SPEC-GAP: templates are only created if the store is empty (§3.10); the flag is set either way.
  if ((await db.count('templates')) === 0) {
    for (const t of DEFAULT_TEMPLATES) {
      u.put('templates', models.createTemplate({ name: t.name, body: t.body, isDefault: true }, now));
    }
  }
  u.put('settings', { key: 'templatesSeeded', value: true });
  await u.commit();
}

// ---------- listings ----------

export async function createListing(db, input, opts = {}) {
  const now = nowOf(opts);
  const listing = models.createListing(input, now);
  const u = new Unit(db, now);
  u.put('listings', listing);
  u.log({ type: 'create', listingId: listing.id, summary: 'Listing created' });
  await u.commit();
  return listing;
}

export async function updateListing(db, id, patch, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'listings', id);
  const after = models.updateListingFields(before, patch, now);
  const changes = models.diffFields(before, after, models.LISTING_EDITABLE_FIELDS);
  if (changes.length === 0) return before;
  const u = new Unit(db, now);
  u.put('listings', after);
  u.log({ type: 'edit', listingId: id, summary: summarizeChanges(changes), meta: { changes } });
  await u.commit();
  return after;
}

export async function setListingStatus(db, id, status, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'listings', id);
  if (!models.LISTING_STATUSES.includes(status)) {
    throw new ValidationError({ status: 'Invalid status' });
  }
  // SPEC-GAP: setting the current status again is a no-op (no history entry, no activity).
  if (before.status === status) return before;
  const at = toISO(now);
  const after = {
    ...before,
    status,
    statusHistory: [...(before.statusHistory || []), { status, at }],
    updatedAt: at,
  };
  const v = models.validateListing(after);
  if (!v.ok) throw new ValidationError(v.errors);
  const u = new Unit(db, now);
  u.put('listings', after);
  u.log({
    type: 'status',
    listingId: id,
    summary: `Status: ${before.status} → ${status}`,
    meta: { from: before.status, to: status },
  });
  await u.commit();
  return after;
}

export async function addListingPhoto(db, id, photo, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'listings', id);
  const photos = before.photos || [];
  if (photos.length >= MAX_PHOTOS) {
    throw new ValidationError({ photos: `Maximum ${MAX_PHOTOS} photos` });
  }
  if (!photo || typeof photo.dataUrl !== 'string' || !photo.dataUrl) {
    throw new ValidationError({ photos: 'Invalid photo' });
  }
  const p = {
    id: photo.id || uid(),
    dataUrl: photo.dataUrl,
    w: photo.w ?? null,
    h: photo.h ?? null,
    bytes: photo.bytes ?? null,
  };
  const after = { ...before, photos: [...photos, p], updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('listings', after);
  u.log({ type: 'photo', listingId: id, summary: 'Photo added', meta: { photoId: p.id } });
  await u.commit();
  return after;
}

export async function removeListingPhoto(db, id, photoId, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'listings', id);
  const photos = before.photos || [];
  if (!photos.some((p) => p.id === photoId)) throw notFound('photos', photoId);
  const after = { ...before, photos: photos.filter((p) => p.id !== photoId), updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('listings', after);
  u.log({ type: 'photo', listingId: id, summary: 'Photo removed', meta: { photoId } });
  await u.commit();
  return after;
}

export async function deleteListing(db, id) {
  await mustGet(db, 'listings', id);
  const [viewings, followups, activities] = await Promise.all([
    db.getAllByIndex('viewings', 'listingId', id),
    db.getAllByIndex('followups', 'listingId', id),
    db.getAllByIndex('activities', 'listingId', id),
  ]);
  const ops = [{ type: 'delete', store: 'listings', key: id }];
  for (const v of viewings) ops.push({ type: 'delete', store: 'viewings', key: v.id });
  for (const f of followups) if (!f.leadId) ops.push({ type: 'delete', store: 'followups', key: f.id });
  for (const a of activities) if (!a.leadId) ops.push({ type: 'delete', store: 'activities', key: a.id });
  // Logs nothing: the listing is gone. Lead-linked follow-ups/activities stay on the lead's timeline.
  await db.batch(ops);
}

// ---------- leads ----------

export async function createLead(db, input, opts = {}) {
  const now = nowOf(opts);
  const { allowDuplicate = false } = opts;
  const lead = models.createLead(input, now);
  const duplicates = findDuplicateLeads(lead, await db.getAll('leads'));
  if (duplicates.length && !allowDuplicate) return { lead: null, duplicates };
  const u = new Unit(db, now);
  u.put('leads', lead);
  u.log({ type: 'create', leadId: lead.id, summary: 'Lead created' });
  await u.commit();
  return { lead, duplicates };
}

export async function updateLead(db, id, patch, opts = {}) {
  const now = nowOf(opts);
  const { allowDuplicate = false } = opts;
  const before = await mustGet(db, 'leads', id);
  const after = models.updateLeadFields(before, patch, now);
  const changes = models.diffFields(before, after, models.LEAD_EDITABLE_FIELDS);
  if (changes.length === 0) return { lead: before, duplicates: [] };
  // SPEC-GAP: duplicates are only checked when the phone or email actually changed, so editing
  // other fields of a lead that was "saved anyway" does not re-warn every time.
  let duplicates = [];
  const contactChanged = after.phoneNorm !== before.phoneNorm || after.emailNorm !== before.emailNorm;
  if (contactChanged) {
    duplicates = findDuplicateLeads(after, await db.getAll('leads'));
    if (duplicates.length && !allowDuplicate) return { lead: null, duplicates };
  }
  const u = new Unit(db, now);
  u.put('leads', after);
  u.log({ type: 'edit', leadId: id, summary: summarizeChanges(changes), meta: { changes } });
  await u.commit();
  return { lead: after, duplicates };
}

function stageActivity(u, before, res, { auto = false, reason = null } = {}) {
  const meta = { from: before.stage, to: res.lead.stage };
  if (reason) meta.reason = reason;
  if (auto) meta.auto = true;
  u.log({ type: 'stage', leadId: before.id, summary: res.summary, meta });
}

export async function moveLeadStage(db, id, toStage, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'leads', id);
  const res = moveStage(before, toStage, { lostReason: opts.lostReason, now });
  if (!res.changed) return before;
  const lead = { ...res.lead, updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('leads', lead);
  stageActivity(u, before, { ...res, lead }, { reason: lead.stage === 'Lost' ? lead.lostReason : null });
  await u.commit();
  return lead;
}

export async function deleteLeadFully(db, id) {
  await mustGet(db, 'leads', id);
  const [viewings, followups, activities] = await Promise.all([
    db.getAllByIndex('viewings', 'leadId', id),
    db.getAllByIndex('followups', 'leadId', id),
    db.getAllByIndex('activities', 'leadId', id),
  ]);
  const ops = [{ type: 'delete', store: 'leads', key: id }];
  for (const v of viewings) ops.push({ type: 'delete', store: 'viewings', key: v.id });
  for (const f of followups) ops.push({ type: 'delete', store: 'followups', key: f.id });
  for (const a of activities) ops.push({ type: 'delete', store: 'activities', key: a.id });
  await db.batch(ops); // logs nothing (§3.13)
  return { viewings: viewings.length, followups: followups.length, activities: activities.length };
}

const INTERACTION_DEFAULT_SUMMARY = { call: 'Called', whatsapp: 'WhatsApp sent', note: null };

export async function logInteraction(db, { type, leadId = null, listingId = null, viewingId = null, summary, meta = {} } = {}, opts = {}) {
  const now = nowOf(opts);
  if (!Object.prototype.hasOwnProperty.call(INTERACTION_DEFAULT_SUMMARY, type)) {
    throw new ValidationError({ type: 'Invalid interaction type' });
  }
  const text = (typeof summary === 'string' ? summary.trim() : '') || INTERACTION_DEFAULT_SUMMARY[type];
  if (!text) throw new ValidationError({ summary: 'Note is required' });
  if (!leadId && !listingId) throw new ValidationError({ leadId: 'A lead or listing is required' });
  const lead = leadId ? await mustGet(db, 'leads', leadId) : null;
  if (listingId) await mustGet(db, 'listings', listingId);

  const u = new Unit(db, now);
  const activity = u.log({ type, leadId, listingId, viewingId, summary: text, meta: meta || {} });
  if (lead && (type === 'call' || type === 'whatsapp')) {
    const to = autoStageFor(lead, 'contacted');
    if (to) {
      const res = moveStage(lead, to, { now, auto: true });
      if (res.changed) {
        const moved = u.put('leads', { ...res.lead, updatedAt: toISO(now) });
        stageActivity(u, lead, { ...res, lead: moved }, { auto: true });
      }
    }
  }
  await u.commit();
  return activity;
}

/**
 * Sets the same Remarks on many leads in ONE batch (Leads list → Select → Set remarks).
 * Each changed lead gets an `edit` activity, so its previous remark stays on its timeline.
 * - onlyEmpty: skip leads that already have remarks (default false: replace, since Remarks is
 *   the latest status).
 * - logWhatsApp: also log a `whatsapp` activity per lead (summary `whatsappSummary`), with the
 *   same New → Contacted auto stage move as sending from the app. For messages sent outside the app.
 * Returns { updated: lead[], skipped: lead[], missing: id[] }.
 */
export async function setRemarksForLeads(db, ids = [], remarks, opts = {}) {
  const now = nowOf(opts);
  const { onlyEmpty = false, logWhatsApp = false } = opts;
  const text = typeof remarks === 'string' ? remarks.trim() : '';
  if (!text) throw new ValidationError({ remarks: 'Remarks are required' });
  const waSummary = (typeof opts.whatsappSummary === 'string' && opts.whatsappSummary.trim()) || INTERACTION_DEFAULT_SUMMARY.whatsapp;
  const u = new Unit(db, now);
  const updated = [];
  const skipped = [];
  const missing = [];
  for (const id of [...new Set(ids)]) {
    const before = await db.get('leads', id);
    if (!before) { missing.push(id); continue; }
    if (onlyEmpty && before.remarks) { skipped.push(before); continue; }
    let lead = before;
    const after = models.updateLeadFields(before, { remarks: text }, now);
    const changes = models.diffFields(before, after, models.LEAD_EDITABLE_FIELDS);
    if (changes.length) {
      lead = u.put('leads', after);
      u.log({ type: 'edit', leadId: id, summary: summarizeChanges(changes), meta: { changes, bulk: true } });
    }
    if (logWhatsApp) {
      u.log({ type: 'whatsapp', leadId: id, summary: waSummary, meta: { bulk: true } });
      const to = autoStageFor(lead, 'contacted');
      if (to) {
        const res = moveStage(lead, to, { now, auto: true });
        if (res.changed) {
          const moved = u.put('leads', { ...res.lead, updatedAt: toISO(now) });
          stageActivity(u, lead, { ...res, lead: moved }, { auto: true });
          lead = moved;
        }
      }
    }
    if (lead === before && !logWhatsApp) { skipped.push(before); continue; }
    updated.push(lead);
  }
  if (u.ops.length) await u.commit();
  return { updated, skipped, missing };
}

// ---------- viewings ----------

function applyAutoViewingStage(u, lead, now) {
  if (!lead) return;
  const current = u.entities.get(`leads:${lead.id}`) || lead;
  const to = autoStageFor(current, 'viewing_scheduled');
  if (!to) return;
  const res = moveStage(current, to, { now, auto: true });
  if (!res.changed) return;
  const moved = u.put('leads', { ...res.lead, updatedAt: toISO(now) });
  stageActivity(u, current, { ...res, lead: moved }, { auto: true });
}

export async function scheduleViewing(db, { leadId, listingId, startAt, durationMin, notes } = {}, opts = {}) {
  const now = nowOf(opts);
  const { force = false } = opts;
  const lead = await mustGet(db, 'leads', leadId);
  const listing = await mustGet(db, 'listings', listingId);
  const settings = await getSettings(db);
  const viewing = models.createViewing({ leadId, listingId, startAt, durationMin, notes }, now, settings);
  const conflicts = findConflicts(viewing, await db.getAll('viewings'));
  if (conflicts.length && !force) return { viewing: null, conflicts };

  const u = new Unit(db, now);
  u.put('viewings', viewing);
  u.log({
    type: 'viewing',
    leadId,
    listingId,
    viewingId: viewing.id,
    summary: `Viewing scheduled: ${listing.address} on ${formatDateTime(viewing.startAt)}`,
    meta: { startAt: viewing.startAt, conflicts: conflicts.map((c) => c.id) },
  });
  applyAutoViewingStage(u, lead, now);
  await u.commit();
  return { viewing, conflicts };
}

export async function recordViewingOutcome(db, id, outcome, opts = {}) {
  const now = nowOf(opts);
  const { newStartAt, force = false } = opts;
  const before = await mustGet(db, 'viewings', id);
  // SPEC-GAP: re-applying the current outcome is a no-op.
  if (before.outcome === outcome) {
    return { viewing: before, newViewing: null, followup: null, conflicts: [] };
  }
  const [lead, listing] = await Promise.all([db.get('leads', before.leadId), db.get('listings', before.listingId)]);
  const res = applyOutcome(before, outcome, { now, newStartAt });
  const viewing = { ...res.viewing };
  let newViewing = res.newViewing ? { ...res.newViewing } : null;
  let conflicts = [];

  if (newViewing) {
    if (!newViewing.rescheduledFromId) newViewing.rescheduledFromId = viewing.id;
    if (!viewing.rescheduledToId) viewing.rescheduledToId = newViewing.id;
    const others = (await db.getAll('viewings')).filter((v) => v.id !== viewing.id);
    conflicts = findConflicts(newViewing, others);
    if (conflicts.length && !force) {
      return { viewing: null, newViewing: null, followup: null, conflicts };
    }
  }

  const u = new Unit(db, now);
  u.put('viewings', viewing);
  const address = addressOf(listing);
  let followup = null;
  const meta = { from: before.outcome, to: viewing.outcome };
  let summary = `Viewing ${viewing.outcome.toLowerCase()}: ${address}`;

  if (viewing.outcome === 'No-show') {
    followup = followupForNoShow(viewing, listing || { id: viewing.listingId, address }, now);
    u.put('followups', followup);
    meta.followupId = followup.id;
    summary = `Viewing no-show: ${address} — follow-up created`;
  }
  if (newViewing) {
    u.put('viewings', newViewing);
    meta.newViewingId = newViewing.id;
    meta.conflicts = conflicts.map((c) => c.id);
    summary = `Viewing rescheduled: ${address} to ${formatDateTime(newViewing.startAt)}`;
  }
  u.log({
    type: 'viewing_outcome',
    leadId: viewing.leadId,
    listingId: viewing.listingId,
    viewingId: viewing.id,
    summary,
    meta,
  });
  if (newViewing) applyAutoViewingStage(u, lead, now);
  await u.commit();
  return { viewing, newViewing, followup, conflicts };
}

export async function recordFeedback(db, id, feedback, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'viewings', id);
  const viewing = { ...applyFeedback(before, feedback, now) };
  const fb = viewing.feedback;
  const at = toISO(now);

  let existing = null;
  if (before.followupId) {
    const f = await db.get('followups', before.followupId);
    // SPEC-GAP: only an OPEN linked follow-up is updated; if it was completed, a new one is created.
    if (f && f.status === 'open') existing = f;
  }
  let followup;
  if (existing) {
    followup = { ...existing, title: fb.nextAction, dueAt: toISO(fb.nextActionDueAt), updatedAt: at };
  } else {
    followup = followupFromFeedback(viewing, fb, now);
  }
  viewing.followupId = followup.id;

  const u = new Unit(db, now);
  u.put('viewings', viewing);
  u.put('followups', followup);
  u.log({
    type: 'feedback',
    leadId: viewing.leadId,
    listingId: viewing.listingId,
    viewingId: viewing.id,
    summary: `Feedback ★${fb.rating}: ${fb.nextAction} (due ${formatDate(fb.nextActionDueAt)})`,
    meta: { rating: fb.rating, objections: fb.objections ?? null, followupId: followup.id },
  });
  await u.commit();
  return { viewing, followup };
}

export async function updateViewingNotes(db, id, notes, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'viewings', id);
  const value = emptyToNull(typeof notes === 'string' ? notes.trim() : notes);
  if ((before.notes ?? null) === value) return before;
  const viewing = { ...before, notes: value, updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('viewings', viewing);
  u.log({
    type: 'edit',
    leadId: viewing.leadId,
    listingId: viewing.listingId,
    viewingId: viewing.id,
    summary: 'Viewing notes updated',
    meta: { changes: [{ field: 'notes', from: before.notes ?? null, to: value }] },
  });
  await u.commit();
  return viewing;
}

// ---------- follow-ups ----------

function followupLinks(f) {
  return { leadId: f.leadId ?? null, listingId: f.listingId ?? null, viewingId: f.viewingId ?? null };
}

export async function createFollowup(db, input, opts = {}) {
  const now = nowOf(opts);
  const followup = models.createFollowup(input, now);
  if (followup.leadId) await mustGet(db, 'leads', followup.leadId);
  if (followup.listingId) await mustGet(db, 'listings', followup.listingId);
  const u = new Unit(db, now);
  u.put('followups', followup);
  u.log({
    ...followupLinks(followup),
    type: 'followup',
    summary: `Follow-up: ${followup.title} (due ${formatDate(followup.dueAt)})`,
    meta: { followupId: followup.id },
  });
  await u.commit();
  return followup;
}

export async function completeFollowup(db, id, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'followups', id);
  if (before.status === 'done') return before;
  const at = toISO(now);
  const followup = { ...before, status: 'done', doneAt: at, updatedAt: at };
  const u = new Unit(db, now);
  u.put('followups', followup);
  u.log({ ...followupLinks(followup), type: 'followup_done', summary: `Follow-up done: ${followup.title}`, meta: { followupId: id } });
  await u.commit();
  return followup;
}

export async function snoozeFollowup(db, id, dueAt, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'followups', id);
  let due;
  try {
    due = toISO(dueAt);
  } catch {
    throw new ValidationError({ dueAt: 'Invalid date' });
  }
  const followup = { ...before, dueAt: due, updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('followups', followup);
  u.log({
    ...followupLinks(followup),
    type: 'followup',
    summary: `Follow-up moved to ${formatDate(due)}`,
    meta: { followupId: id, from: before.dueAt, to: due },
  });
  await u.commit();
  return followup;
}

export async function reopenFollowup(db, id, opts = {}) {
  const now = nowOf(opts);
  const before = await mustGet(db, 'followups', id);
  if (before.status === 'open') return before;
  const followup = { ...before, status: 'open', doneAt: null, updatedAt: toISO(now) };
  const u = new Unit(db, now);
  u.put('followups', followup);
  u.log({ ...followupLinks(followup), type: 'followup', summary: `Follow-up reopened: ${followup.title}`, meta: { followupId: id } });
  await u.commit();
  return followup;
}

// ---------- timelines & lookups ----------

export async function getTimeline(db, { leadId, listingId } = {}) {
  if (leadId) return sortTimeline(await db.getAllByIndex('activities', 'leadId', leadId));
  if (listingId) return sortTimeline(await db.getAllByIndex('activities', 'listingId', listingId));
  return [];
}

const byStartDesc = (a, b) => (a.startAt < b.startAt ? 1 : a.startAt > b.startAt ? -1 : 0);
const byDueAsc = (a, b) => (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0);

export async function getLeadBundle(db, id) {
  const lead = await mustGet(db, 'leads', id);
  const [viewings, followups, activities, listings, settings] = await Promise.all([
    db.getAllByIndex('viewings', 'leadId', id),
    db.getAllByIndex('followups', 'leadId', id),
    db.getAllByIndex('activities', 'leadId', id),
    db.getAll('listings'),
    getSettings(db),
  ]);
  return {
    lead,
    viewings: viewings.sort(byStartDesc),
    followups: followups.sort(byDueAsc),
    activities: sortTimeline(activities),
    matches: matchListingsForLead(lead, listings, { tolerancePct: settings.matchTolerancePct }),
  };
}

export async function getListingBundle(db, id) {
  const listing = await mustGet(db, 'listings', id);
  const [viewings, followups, activities, leads, settings] = await Promise.all([
    db.getAllByIndex('viewings', 'listingId', id),
    db.getAllByIndex('followups', 'listingId', id),
    db.getAllByIndex('activities', 'listingId', id),
    db.getAll('leads'),
    getSettings(db),
  ]);
  return {
    listing,
    viewings: viewings.sort(byStartDesc),
    followups: followups.sort(byDueAsc),
    activities: sortTimeline(activities),
    matches: matchLeadsForListing(listing, leads, { tolerancePct: settings.matchTolerancePct }),
  };
}

// ---------- templates ----------
// Templates are not linked to a lead or listing, so (per §5.10 linkage rule) no activity is logged.

export async function saveTemplate(db, input = {}, opts = {}) {
  const now = nowOf(opts);
  let template;
  const existing = input.id ? await db.get('templates', input.id) : undefined;
  if (existing) {
    template = {
      ...existing,
      name: typeof input.name === 'string' ? input.name.trim() : existing.name,
      body: typeof input.body === 'string' ? input.body : existing.body,
      updatedAt: toISO(now),
    };
    const v = models.validateTemplate(template);
    if (!v.ok) throw new ValidationError(v.errors);
  } else {
    template = models.createTemplate(input, now);
  }
  await db.batch([{ type: 'put', store: 'templates', value: template }]);
  return template;
}

export async function deleteTemplate(db, id) {
  await mustGet(db, 'templates', id);
  await db.batch([{ type: 'delete', store: 'templates', key: id }]);
}

// ---------- CSV ----------

/** Pairs each parsed input with its 1-based data row number. */
function rowNumbers(inputs, errors) {
  if (inputs.every((x) => x && (Number.isInteger(x._row) || Number.isInteger(x.row)))) {
    return inputs.map((x) => (Number.isInteger(x._row) ? x._row : x.row));
  }
  // Fallback: inputs are the data rows without errors, in order.
  const errRows = new Set(errors.map((e) => e.row));
  const out = [];
  let r = 1;
  for (let i = 0; i < inputs.length; i++) {
    while (errRows.has(r)) r++;
    out.push(r++);
  }
  return out;
}

function stripRowKey(input) {
  if (!input || (!('_row' in input) && !('row' in input))) return input;
  const { _row, row, ...rest } = input; // eslint-disable-line no-unused-vars
  return rest;
}

function validCreatedAt(v) {
  if (v === null || v === undefined || v === '') return null;
  try {
    return toISO(v);
  } catch {
    return null;
  }
}

function errMessage(err) {
  if (err instanceof ValidationError || err?.name === 'ValidationError') {
    const msgs = Object.values(err.errors || {});
    return msgs.length ? msgs.join('; ') : err.message;
  }
  return err?.message || String(err);
}

export async function importLeadsCSV(db, text, opts = {}) {
  const now = nowOf(opts);
  const { skipDuplicates = true } = opts;
  const parsed = csvToLeadInputs(text);
  const errors = [...parsed.errors];
  const rows = rowNumbers(parsed.inputs, parsed.errors);
  const candidates = [];
  const candRows = [];
  parsed.inputs.forEach((raw, i) => {
    const input = stripRowKey(raw);
    try {
      let lead = models.createLead(input, now);
      const created = validCreatedAt(input.createdAt);
      if (created) lead = { ...lead, createdAt: created };
      if (input.stage && input.stage !== lead.stage) {
        const res = moveStage(lead, input.stage, { lostReason: input.lostReason, now });
        lead = res.lead;
      }
      candidates.push(lead);
      candRows.push(rows[i]);
    } catch (err) {
      errors.push({ row: rows[i], message: errMessage(err) });
    }
  });

  const skipped = [];
  let toImport = candidates;
  if (skipDuplicates) {
    const existing = await db.getAll('leads');
    const { duplicates } = dedupeRows(candidates, existing);
    const dupIdx = new Set(duplicates.map((d) => d.index));
    for (const d of duplicates) {
      skipped.push({ row: candRows[d.index], reason: `Duplicate of ${d.duplicateOf.name} (${d.matchedOn.join(', ')})` });
    }
    toImport = candidates.filter((_, i) => !dupIdx.has(i));
  }

  const u = new Unit(db, now);
  for (const lead of toImport) {
    u.put('leads', lead);
    u.log({ type: 'import', leadId: lead.id, summary: 'Imported from CSV' });
  }
  await u.commit();
  errors.sort((a, b) => a.row - b.row);
  skipped.sort((a, b) => a.row - b.row);
  return { imported: toImport.length, skipped, errors };
}

export async function importListingsCSV(db, text, opts = {}) {
  const now = nowOf(opts);
  const parsed = csvToListingInputs(text);
  const errors = [...parsed.errors];
  const rows = rowNumbers(parsed.inputs, parsed.errors);
  const u = new Unit(db, now);
  let imported = 0;
  parsed.inputs.forEach((raw, i) => {
    const input = stripRowKey(raw);
    try {
      let listing = models.createListing(input, now);
      const created = validCreatedAt(input.createdAt);
      if (created) listing = { ...listing, createdAt: created };
      u.put('listings', listing);
      u.log({ type: 'import', listingId: listing.id, summary: 'Imported from CSV' });
      imported++;
    } catch (err) {
      errors.push({ row: rows[i], message: errMessage(err) });
    }
  });
  await u.commit();
  errors.sort((a, b) => a.row - b.row);
  return { imported, skipped: [], errors };
}

const byCreatedAsc = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

export async function exportLeadsCSV(db) {
  return leadsToCSV((await db.getAll('leads')).sort(byCreatedAsc));
}

export async function exportListingsCSV(db) {
  return listingsToCSV((await db.getAll('listings')).sort(byCreatedAsc));
}

// ---------- settings / PIN ----------

async function requireCurrentPin(settings, currentPin) {
  if (!settings.pinHash) return;
  const ok = typeof currentPin === 'string' || typeof currentPin === 'number'
    ? await verifyPin(String(currentPin), settings)
    : false;
  if (!ok) throw new ValidationError({ currentPin: 'Current PIN is incorrect' });
}

export async function setPin(db, pin, opts = {}) {
  const settings = await getSettings(db);
  await requireCurrentPin(settings, opts.currentPin);
  const record = await createPinRecord(String(pin ?? ''));
  await setSettings(db, record);
}

export async function clearPin(db, opts = {}) {
  const settings = await getSettings(db);
  if (!settings.pinHash) return;
  await requireCurrentPin(settings, opts.currentPin);
  await setSettings(db, { pinHash: null, pinSalt: null, pinIterations: models.DEFAULT_SETTINGS.pinIterations });
}

export async function eraseAllData(db) {
  await db.batch(STORE_NAMES.map((store) => ({ type: 'clear', store })));
}

export async function markNotified(db, keys = []) {
  const settings = await getSettings(db);
  const list = [...(settings.notifiedKeys || [])];
  for (const k of keys) if (!list.includes(k)) list.push(k);
  await setSettings(db, { notifiedKeys: list.slice(-200) });
}

// EXTRA (not in §5.16, additive): settings writes for the Settings screen, so the UI never writes
// the DB directly. PIN keys are ignored here (use setPin/clearPin).
export async function updateSettings(db, patch = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!PIN_KEYS.includes(k) && v !== undefined) clean[k] = v;
  }
  return setSettings(db, clean);
}

export { getSettings };
