import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as svc from '../../app/js/core/services.js';
import { getSettings } from '../../app/js/core/db.js';
import { buildDashboard } from '../../app/js/core/followups.js';
import { ValidationError } from '../../app/js/core/models.js';
import { freshDB, sg, NOW, DAY } from './helpers.js';

let db;
beforeEach(async () => { db = await freshDB(); });
afterEach(() => { db?.close(); });

const later = (mins) => new Date(NOW.getTime() + mins * 60000);
const acts = (q) => svc.getTimeline(db, q);

/** Counts db.batch calls made during fn. */
async function countBatches(fn) {
  const orig = db.batch.bind(db);
  const calls = [];
  db.batch = (ops) => { calls.push(ops); return orig(ops); };
  try { await fn(); } finally { db.batch = orig; }
  return calls;
}

async function mkListing(over = {}, now = NOW) {
  return svc.createListing(db, { address: '1 Orchard Rd', listingType: 'Sale', price: 1000000, bedrooms: 3, propertyType: 'Condo', ...over }, { now });
}
async function mkLead(over = {}, now = NOW, opts = {}) {
  const r = await svc.createLead(db, { name: 'Alice Tan', ...over }, { now, ...opts });
  return r.lead;
}

describe('leads', () => {
  it('createLead logs a create activity and sets lastActivityAt, in one batch', async () => {
    let res;
    const calls = await countBatches(async () => { res = await svc.createLead(db, { name: 'Alice', phone: '91234567' }, { now: NOW }); });
    expect(calls).toHaveLength(1);
    expect(calls[0].map((o) => o.store).sort()).toEqual(['activities', 'leads']);
    expect(res.duplicates).toEqual([]);
    const stored = await db.get('leads', res.lead.id);
    expect(stored.lastActivityAt).toBe(NOW.toISOString());
    const tl = await acts({ leadId: res.lead.id });
    expect(tl).toHaveLength(1);
    expect(tl[0]).toMatchObject({ type: 'create', leadId: res.lead.id, at: NOW.toISOString() });
  });

  it('createLead with a duplicate returns lead:null with duplicates; allowDuplicate saves', async () => {
    const a = await mkLead({ phone: '9123 4567', email: 'a@x.com' });
    const r = await svc.createLead(db, { name: 'Different Name', phone: '+65 9123-4567' }, { now: NOW });
    expect(r.lead).toBeNull();
    expect(r.duplicates).toHaveLength(1);
    expect(r.duplicates[0].lead.id).toBe(a.id);
    expect(r.duplicates[0].matchedOn).toEqual(['phone']);
    expect(await db.count('leads')).toBe(1);
    expect(await db.count('activities')).toBe(1);
    const r2 = await svc.createLead(db, { name: 'Different Name', phone: '+65 9123-4567' }, { now: NOW, allowDuplicate: true });
    expect(r2.lead).not.toBeNull();
    expect(await db.count('leads')).toBe(2);
  });

  it('createLead throws ValidationError on invalid input and writes nothing', async () => {
    await expect(svc.createLead(db, { name: '' }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.count('leads')).toBe(0);
    expect(await db.count('activities')).toBe(0);
  });

  it('updateLead logs a diff and creates no activity when nothing changed', async () => {
    const a = await mkLead({ budgetMax: 1000000 });
    const r = await svc.updateLead(db, a.id, { budgetMax: 1200000, temperature: 'Hot' }, { now: later(5) });
    expect(r.lead.budgetMax).toBe(1200000);
    let tl = await acts({ leadId: a.id });
    expect(tl).toHaveLength(2);
    expect(tl[0].type).toBe('edit');
    expect(tl[0].summary).toBe('Edited: budgetMax S$1,000,000 → S$1,200,000; temperature Warm → Hot');
    expect(tl[0].meta.changes).toEqual([
      { field: 'budgetMax', from: 1000000, to: 1200000 },
      { field: 'temperature', from: 'Warm', to: 'Hot' },
    ]);
    expect((await db.get('leads', a.id)).lastActivityAt).toBe(later(5).toISOString());

    const r2 = await svc.updateLead(db, a.id, { budgetMax: 'S$1,200,000', temperature: 'Hot', remarks: '' }, { now: later(10) });
    expect(r2.lead.updatedAt).toBe(later(5).toISOString());
    tl = await acts({ leadId: a.id });
    expect(tl).toHaveLength(2);
  });

  it('updateLead duplicate check excludes self and warns against others', async () => {
    const a = await mkLead({ phone: '91234567' });
    const b = await mkLead({ name: 'Bob', phone: '81234567' });
    // same number in another format -> not a change, no self-duplicate
    const self = await svc.updateLead(db, a.id, { phone: '+65 9123 4567', remarks: 'x' }, { now: later(1) });
    expect(self.lead).not.toBeNull();
    expect(self.duplicates).toEqual([]);
    const r = await svc.updateLead(db, b.id, { phone: '9123-4567' }, { now: later(2) });
    expect(r.lead).toBeNull();
    expect(r.duplicates.map((d) => d.lead.id)).toEqual([a.id]);
    expect((await db.get('leads', b.id)).phoneNorm).toBe('+6581234567');
    const r2 = await svc.updateLead(db, b.id, { phone: '9123-4567' }, { now: later(2), allowDuplicate: true });
    expect(r2.lead.phoneNorm).toBe('+6591234567');
  });

  it('missing ids reject with Not found', async () => {
    await expect(svc.updateLead(db, 'nope', {}, { now: NOW })).rejects.toThrow('Not found: leads nope');
    await expect(svc.moveLeadStage(db, 'nope', 'Won', { now: NOW })).rejects.toThrow(/Not found/);
  });

  it('moveLeadStage to Lost without a reason rejects; with reason logs stage activity', async () => {
    const a = await mkLead();
    await expect(svc.moveLeadStage(db, a.id, 'Lost', { now: later(1) })).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.moveLeadStage(db, a.id, 'Lost', { now: later(1), lostReason: '  ' })).rejects.toBeInstanceOf(ValidationError);
    expect((await db.get('leads', a.id)).stage).toBe('New');
    const lead = await svc.moveLeadStage(db, a.id, 'Lost', { now: later(2), lostReason: 'Budget mismatch' });
    expect(lead).toMatchObject({ stage: 'Lost', lostReason: 'Budget mismatch', stageChangedAt: later(2).toISOString() });
    const tl = await acts({ leadId: a.id });
    expect(tl[0]).toMatchObject({ type: 'stage', summary: 'Stage: New → Lost — Budget mismatch' });
    expect(tl[0].meta.auto).toBeUndefined();
    // same-stage: no-op, no activity
    await svc.moveLeadStage(db, a.id, 'Lost', { now: later(3), lostReason: 'Other' });
    expect(await acts({ leadId: a.id })).toHaveLength(2);
    // reopen clears lostReason
    const re = await svc.moveLeadStage(db, a.id, 'Contacted', { now: later(4) });
    expect(re.lostReason).toBeNull();
    expect(re.stageHistory.map((h) => h.stage)).toEqual(['New', 'Lost', 'Contacted']);
  });

  it('logInteraction call moves New → Contacted, with 2 activities (call + stage auto)', async () => {
    const a = await mkLead({}, NOW);
    const calls = await countBatches(() => svc.logInteraction(db, { type: 'call', leadId: a.id }, { now: later(5) }));
    expect(calls).toHaveLength(1);
    const lead = await db.get('leads', a.id);
    expect(lead.stage).toBe('Contacted');
    expect(lead.lastActivityAt).toBe(later(5).toISOString());
    const tl = (await acts({ leadId: a.id })).filter((x) => x.at === later(5).toISOString());
    expect(tl).toHaveLength(2);
    const call = tl.find((x) => x.type === 'call');
    const stage = tl.find((x) => x.type === 'stage');
    expect(call.summary).toBe('Called');
    expect(stage.summary).toBe('Stage: New → Contacted');
    expect(stage.meta.auto).toBe(true);
  });

  it('whatsapp also auto-moves; note does not; no auto-move from Viewing', async () => {
    const a = await mkLead();
    await svc.logInteraction(db, { type: 'note', leadId: a.id, summary: 'Prefers weekends' }, { now: later(1) });
    expect((await db.get('leads', a.id)).stage).toBe('New');
    await svc.logInteraction(db, { type: 'whatsapp', leadId: a.id, meta: { templateId: 't1' } }, { now: later(2) });
    expect((await db.get('leads', a.id)).stage).toBe('Contacted');
    const wa = (await acts({ leadId: a.id })).find((x) => x.type === 'whatsapp');
    expect(wa).toMatchObject({ summary: 'WhatsApp sent', meta: { templateId: 't1' } });

    const b = await mkLead({ name: 'B' });
    await svc.moveLeadStage(db, b.id, 'Viewing', { now: later(3) });
    await svc.logInteraction(db, { type: 'call', leadId: b.id }, { now: later(4) });
    expect((await db.get('leads', b.id)).stage).toBe('Viewing');
    const t = await acts({ leadId: b.id });
    expect(t.filter((x) => x.type === 'stage')).toHaveLength(1);
  });

  it('logInteraction validation', async () => {
    await expect(svc.logInteraction(db, { type: 'note', summary: 'x' }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
    const a = await mkLead();
    await expect(svc.logInteraction(db, { type: 'note', leadId: a.id, summary: '  ' }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.logInteraction(db, { type: 'sms', leadId: a.id }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
  });

  it('timeline order follows at desc across calls', async () => {
    const a = await mkLead({}, NOW);
    await svc.logInteraction(db, { type: 'note', leadId: a.id, summary: 'first' }, { now: later(10) });
    await svc.logInteraction(db, { type: 'note', leadId: a.id, summary: 'second' }, { now: later(20) });
    const tl = await acts({ leadId: a.id });
    expect(tl.map((x) => x.summary)).toEqual(['second', 'first', 'Lead created']);
  });
});

describe('listings', () => {
  it('createListing logs create; updateListing diff and no-op', async () => {
    const l = await mkListing();
    expect(l.lastActivityAt).toBe(NOW.toISOString());
    expect((await acts({ listingId: l.id }))[0]).toMatchObject({ type: 'create', summary: 'Listing created' });
    const u = await svc.updateListing(db, l.id, { price: 'S$1,150,000', bedrooms: 4 }, { now: later(5) });
    expect(u.price).toBe(1150000);
    const tl = await acts({ listingId: l.id });
    expect(tl[0].summary).toBe('Edited: price S$1,000,000 → S$1,150,000; bedrooms 3 → 4');
    expect((await db.get('listings', l.id)).lastActivityAt).toBe(later(5).toISOString());
    await svc.updateListing(db, l.id, { price: 1150000 }, { now: later(6) });
    expect(await acts({ listingId: l.id })).toHaveLength(2);
  });

  it('setListingStatus appends history and an activity; invalid combo rejected', async () => {
    const l = await mkListing();
    const u = await svc.setListingStatus(db, l.id, 'Under offer', { now: later(5) });
    expect(u.statusHistory).toEqual([
      { status: 'Available', at: NOW.toISOString() },
      { status: 'Under offer', at: later(5).toISOString() },
    ]);
    const tl = await acts({ listingId: l.id });
    expect(tl[0]).toMatchObject({ type: 'status', summary: 'Status: Available → Under offer' });
    await expect(svc.setListingStatus(db, l.id, 'Rented', { now: later(6) })).rejects.toBeInstanceOf(ValidationError);
    const back = await svc.setListingStatus(db, l.id, 'Available', { now: later(7) });
    expect(back.statusHistory).toHaveLength(3);
    await svc.setListingStatus(db, l.id, 'Sold', { now: later(8) });
    expect((await db.get('listings', l.id)).status).toBe('Sold');
  });

  it('photos: add/remove log photo activities; max 8', async () => {
    const l = await mkListing();
    let cur;
    for (let i = 0; i < 8; i++) cur = await svc.addListingPhoto(db, l.id, { dataUrl: 'data:image/jpeg;base64,AAA', w: 1, h: 1, bytes: 3 }, { now: later(i + 1) });
    expect(cur.photos).toHaveLength(8);
    await expect(svc.addListingPhoto(db, l.id, { dataUrl: 'data:x' }, { now: later(20) })).rejects.toBeInstanceOf(ValidationError);
    const removed = await svc.removeListingPhoto(db, l.id, cur.photos[0].id, { now: later(21) });
    expect(removed.photos).toHaveLength(7);
    const photoActs = (await acts({ listingId: l.id })).filter((a) => a.type === 'photo');
    expect(photoActs).toHaveLength(9);
  });

  it('14-day rule driven by activities (via buildDashboard on loadAll)', async () => {
    const created = new Date(NOW.getTime() - 30 * DAY);
    const stale = await mkListing({ address: 'Stale Rd' }, created);
    const fresh = await mkListing({ address: 'Fresh Rd' }, created);
    const sold = await mkListing({ address: 'Sold Rd' }, created);
    await svc.setListingStatus(db, sold.id, 'Sold', { now: created });
    await svc.logInteraction(db, { type: 'note', listingId: stale.id, summary: 'Ad refreshed' }, { now: new Date(NOW.getTime() - 15 * DAY) });
    await svc.logInteraction(db, { type: 'note', listingId: fresh.id, summary: 'Owner called' }, { now: new Date(NOW.getTime() - 1 * DAY) });
    const dash = buildDashboard(await svc.loadAll(db), NOW);
    expect(dash.stale.map((s) => s.listing.address)).toEqual(['Stale Rd']);
    expect(dash.stale[0].daysSince).toBe(15);
  });

  it('a lead activity linked to a listing also bumps the listing', async () => {
    const l = await mkListing({}, new Date(NOW.getTime() - 30 * DAY));
    const a = await mkLead();
    await svc.logInteraction(db, { type: 'call', leadId: a.id, listingId: l.id }, { now: later(1) });
    expect((await db.get('listings', l.id)).lastActivityAt).toBe(later(1).toISOString());
    expect((await db.get('leads', a.id)).lastActivityAt).toBe(later(1).toISOString());
  });

  it('deleteListing removes its viewings and listing-only records but keeps lead-linked ones', async () => {
    const l = await mkListing();
    const a = await mkLead({ phone: '91234567' });
    await svc.createFollowup(db, { title: 'Re-shoot photos', dueAt: later(60), listingId: l.id }, { now: later(1) });
    await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 12, 10).toISOString() }, { now: later(2) });
    await svc.deleteListing(db, l.id);
    expect(await db.get('listings', l.id)).toBeUndefined();
    expect(await db.count('viewings')).toBe(0);
    expect(await db.count('followups')).toBe(0);
    expect((await db.getAll('activities')).every((x) => x.leadId)).toBe(true);
    expect(await db.get('leads', a.id)).toBeTruthy();
  });
});

describe('viewings', () => {
  async function setup() {
    const l = await mkListing({ address: '123 Tampines St 11' });
    const a = await mkLead();
    await svc.moveLeadStage(db, a.id, 'Contacted', { now: later(1) });
    return { l, a };
  }

  it('scheduleViewing moves Contacted → Viewing, logs viewing activity and bumps listing lastActivityAt', async () => {
    const { l, a } = await setup();
    const startAt = sg(2026, 12, 14, 15).toISOString();
    const calls = await countBatches(async () => {
      const r = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt }, { now: later(5) });
      expect(r.conflicts).toEqual([]);
      expect(r.viewing).toMatchObject({ durationMin: 30, endAt: sg(2026, 12, 14, 15, 30).toISOString(), outcome: 'Scheduled' });
    });
    expect(calls).toHaveLength(1);
    expect((await db.get('leads', a.id)).stage).toBe('Viewing');
    expect((await db.get('listings', l.id)).lastActivityAt).toBe(later(5).toISOString());
    const tl = await acts({ listingId: l.id });
    const va = tl.find((x) => x.type === 'viewing');
    expect(va.summary).toBe('Viewing scheduled: 123 Tampines St 11 on Mon, 14 Dec 2026, 3:00 pm');
    expect(va.leadId).toBe(a.id);
    const stage = (await acts({ leadId: a.id })).find((x) => x.type === 'stage' && x.meta.auto);
    expect(stage.summary).toBe('Stage: Contacted → Viewing');
  });

  it('uses settings.defaultViewingMinutes', async () => {
    const { l, a } = await setup();
    await svc.updateSettings(db, { defaultViewingMinutes: 45 });
    const r = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString() }, { now: later(5) });
    expect(r.viewing.durationMin).toBe(45);
  });

  it('returns conflicts without saving, saves with force; touching is fine', async () => {
    const { l, a } = await setup();
    const l2 = await mkListing({ address: 'Other' });
    const b = await mkLead({ name: 'Bob' });
    const first = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString(), durationMin: 60 }, { now: later(5) });
    const before = { v: await db.count('viewings'), a: await db.count('activities') };
    const clash = await svc.scheduleViewing(db, { leadId: b.id, listingId: l2.id, startAt: sg(2026, 12, 14, 15, 30).toISOString() }, { now: later(6) });
    expect(clash.viewing).toBeNull();
    expect(clash.conflicts.map((c) => c.id)).toEqual([first.viewing.id]);
    expect(await db.count('viewings')).toBe(before.v);
    expect(await db.count('activities')).toBe(before.a);
    expect((await db.get('leads', b.id)).stage).toBe('New');
    const forced = await svc.scheduleViewing(db, { leadId: b.id, listingId: l2.id, startAt: sg(2026, 12, 14, 15, 30).toISOString() }, { now: later(7), force: true });
    expect(forced.viewing).not.toBeNull();
    expect(forced.conflicts).toHaveLength(1);
    expect(await db.count('viewings')).toBe(before.v + 1);
    const touching = await svc.scheduleViewing(db, { leadId: b.id, listingId: l2.id, startAt: sg(2026, 12, 14, 16, 0).toISOString() }, { now: later(8) });
    expect(touching.conflicts).toEqual([]);
    expect(touching.viewing).not.toBeNull();
  });

  it('recordFeedback creates a follow-up, sets outcome Done, and on a second record updates the same follow-up', async () => {
    const { l, a } = await setup();
    const { viewing } = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 10, 10).toISOString() }, { now: later(-180) });
    const r1 = await svc.recordFeedback(db, viewing.id, { rating: 4, objections: 'West sun', nextAction: 'Send comparables', nextActionDueAt: sg(2026, 12, 12, 9).toISOString() }, { now: later(5) });
    expect(r1.viewing.outcome).toBe('Done');
    expect(r1.viewing.followupId).toBe(r1.followup.id);
    expect(r1.followup).toMatchObject({ title: 'Send comparables', dueAt: sg(2026, 12, 12, 9).toISOString(), leadId: a.id, listingId: l.id, viewingId: viewing.id, source: 'feedback', status: 'open' });
    const fbAct = (await acts({ leadId: a.id })).find((x) => x.type === 'feedback');
    expect(fbAct.summary).toBe('Feedback ★4: Send comparables (due Sat, 12 Dec 2026)');
    expect(fbAct.meta).toMatchObject({ rating: 4, objections: 'West sun' });

    const r2 = await svc.recordFeedback(db, viewing.id, { rating: 2, nextAction: 'Call to discuss price', nextActionDueAt: sg(2026, 12, 13, 9).toISOString() }, { now: later(10) });
    expect(r2.followup.id).toBe(r1.followup.id);
    expect(await db.count('followups')).toBe(1);
    const f = await db.get('followups', r1.followup.id);
    expect(f).toMatchObject({ title: 'Call to discuss price', dueAt: sg(2026, 12, 13, 9).toISOString() });
    expect((await db.get('viewings', viewing.id)).feedback.rating).toBe(2);
  });

  it('feedback cannot be recorded on Cancelled/No-show viewings', async () => {
    const { l, a } = await setup();
    const { viewing } = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 10, 10).toISOString() }, { now: later(-180) });
    await svc.recordViewingOutcome(db, viewing.id, 'Cancelled', { now: later(1) });
    await expect(svc.recordFeedback(db, viewing.id, { rating: 4, nextAction: 'x', nextActionDueAt: later(100).toISOString() }, { now: later(2) }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(await db.count('followups')).toBe(0);
  });

  it('No-show creates a follow-up due tomorrow at 09:00 local', async () => {
    const { l, a } = await setup();
    const { viewing } = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 10, 10).toISOString() }, { now: later(-180) });
    const r = await svc.recordViewingOutcome(db, viewing.id, 'No-show', { now: NOW });
    expect(r.viewing.outcome).toBe('No-show');
    expect(r.followup).toMatchObject({ source: 'no-show', title: 'Follow up no-show: 123 Tampines St 11', dueAt: '2026-12-11T01:00:00.000Z', status: 'open', leadId: a.id });
    expect(await db.get('followups', r.followup.id)).toBeTruthy();
    expect((await acts({ leadId: a.id })).some((x) => x.type === 'viewing_outcome')).toBe(true);
    // correction No-show -> Done allowed; invalid change rejected
    await svc.recordViewingOutcome(db, viewing.id, 'Done', { now: later(1) });
    await expect(svc.recordViewingOutcome(db, viewing.id, 'Cancelled', { now: later(2) })).rejects.toBeInstanceOf(ValidationError);
  });

  it('Reschedule creates the linked viewing; conflicts block unless force', async () => {
    const { l, a } = await setup();
    const { viewing } = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString(), durationMin: 45 }, { now: later(5) });
    const r = await svc.recordViewingOutcome(db, viewing.id, 'Rescheduled', { now: later(6), newStartAt: sg(2026, 12, 15, 11).toISOString() });
    expect(r.viewing).toMatchObject({ outcome: 'Rescheduled', rescheduledToId: r.newViewing.id });
    expect(r.newViewing).toMatchObject({ outcome: 'Scheduled', rescheduledFromId: viewing.id, leadId: a.id, listingId: l.id, durationMin: 45 });
    expect(await db.get('viewings', r.newViewing.id)).toBeTruthy();
    expect((await db.get('viewings', viewing.id)).outcome).toBe('Rescheduled');

    // a second viewing whose reschedule would clash with the new one
    const b = await mkLead({ name: 'Bob' });
    const { viewing: v2 } = await svc.scheduleViewing(db, { leadId: b.id, listingId: l.id, startAt: sg(2026, 12, 16, 11).toISOString() }, { now: later(7) });
    const blocked = await svc.recordViewingOutcome(db, v2.id, 'Rescheduled', { now: later(8), newStartAt: sg(2026, 12, 15, 11, 15).toISOString() });
    expect(blocked).toMatchObject({ viewing: null, newViewing: null, followup: null });
    expect(blocked.conflicts.map((c) => c.id)).toEqual([r.newViewing.id]);
    expect((await db.get('viewings', v2.id)).outcome).toBe('Scheduled');
    const forced = await svc.recordViewingOutcome(db, v2.id, 'Rescheduled', { now: later(9), newStartAt: sg(2026, 12, 15, 11, 15).toISOString(), force: true });
    expect(forced.newViewing).not.toBeNull();
    expect(forced.conflicts).toHaveLength(1);
  });

  it('Rescheduled without newStartAt rejects', async () => {
    const { l, a } = await setup();
    const { viewing } = await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString() }, { now: later(5) });
    await expect(svc.recordViewingOutcome(db, viewing.id, 'Rescheduled', { now: later(6) })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('follow-ups', () => {
  it('create, complete, snooze, reopen log activities', async () => {
    const a = await mkLead();
    const f = await svc.createFollowup(db, { title: 'Call back', dueAt: sg(2026, 12, 11, 9).toISOString(), leadId: a.id }, { now: later(1) });
    expect(f.source).toBe('manual');
    const s = await svc.snoozeFollowup(db, f.id, sg(2026, 12, 14, 9).toISOString(), { now: later(2) });
    expect(s.dueAt).toBe(sg(2026, 12, 14, 9).toISOString());
    const done = await svc.completeFollowup(db, f.id, { now: later(3) });
    expect(done).toMatchObject({ status: 'done', doneAt: later(3).toISOString() });
    const re = await svc.reopenFollowup(db, f.id, { now: later(4) });
    expect(re).toMatchObject({ status: 'open', doneAt: null });
    const tl = await acts({ leadId: a.id });
    expect(tl.map((x) => x.type)).toEqual(['followup', 'followup_done', 'followup', 'followup', 'create']);
    expect(tl[2].summary).toBe('Follow-up moved to Mon, 14 Dec 2026');
  });

  it('createFollowup requires a link', async () => {
    await expect(svc.createFollowup(db, { title: 'x', dueAt: later(10).toISOString() }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('deleteLeadFully', () => {
  it('removes all linked records and leaves other leads intact; logs nothing', async () => {
    const l = await mkListing();
    const a = await mkLead({ phone: '91234567' });
    const b = await mkLead({ name: 'Bob', phone: '81234567' });
    for (const [lead, h] of [[a, 10], [b, 14]]) {
      const { viewing } = await svc.scheduleViewing(db, { leadId: lead.id, listingId: l.id, startAt: sg(2026, 12, 9, h).toISOString() }, { now: later(-2000) });
      await svc.recordFeedback(db, viewing.id, { rating: 3, nextAction: 'Follow up', nextActionDueAt: sg(2026, 12, 12, 9).toISOString() }, { now: later(1) });
      await svc.logInteraction(db, { type: 'note', leadId: lead.id, summary: 'hello' }, { now: later(2) });
    }
    const bActsBefore = (await acts({ leadId: b.id })).length;
    const res = await svc.deleteLeadFully(db, a.id);
    expect(res.viewings).toBe(1);
    expect(res.followups).toBe(1);
    expect(res.activities).toBeGreaterThanOrEqual(4);
    expect(await db.get('leads', a.id)).toBeUndefined();
    const all = {
      viewings: await db.getAll('viewings'), followups: await db.getAll('followups'), activities: await db.getAll('activities'),
    };
    for (const recs of Object.values(all)) expect(recs.some((r) => r.leadId === a.id)).toBe(false);
    expect(JSON.stringify(await db.getAll('activities'))).not.toContain(a.id);
    expect(all.viewings).toHaveLength(1);
    expect(all.followups).toHaveLength(1);
    expect((await acts({ leadId: b.id })).length).toBe(bActsBefore);
    expect(await db.get('leads', b.id)).toBeTruthy();
    expect(await db.get('listings', l.id)).toBeTruthy();
  });
});

describe('atomic activity logging', () => {
  it('if the batch fails, neither the entity nor its activity is written', async () => {
    const orig = db.batch.bind(db);
    db.batch = (ops) => orig([...ops, { type: 'put', store: 'listings', value: { notAnId: 1 } }]);
    await expect(svc.createLead(db, { name: 'Ghost' }, { now: NOW })).rejects.toBeTruthy();
    db.batch = orig;
    expect(await db.count('leads')).toBe(0);
    expect(await db.count('activities')).toBe(0);
  });

  it('a failed stage auto-move batch leaves lead stage and call activity untouched', async () => {
    const a = await mkLead();
    const orig = db.batch.bind(db);
    db.batch = (ops) => orig([...ops, { type: 'put', store: 'leads', value: { noId: true } }]);
    await expect(svc.logInteraction(db, { type: 'call', leadId: a.id }, { now: later(1) })).rejects.toBeTruthy();
    db.batch = orig;
    expect((await db.get('leads', a.id)).stage).toBe('New');
    expect(await acts({ leadId: a.id })).toHaveLength(1);
  });

  it('every activity written in a service call shares the same at and matches lastActivityAt', async () => {
    const l = await mkListing();
    const a = await mkLead();
    await svc.scheduleViewing(db, { leadId: a.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString() }, { now: later(9) });
    const recent = (await db.getAll('activities')).filter((x) => x.at === later(9).toISOString());
    expect(recent.map((x) => x.type).sort()).toEqual(['stage', 'viewing']);
    expect((await db.get('leads', a.id)).lastActivityAt).toBe(later(9).toISOString());
    expect((await db.get('listings', l.id)).lastActivityAt).toBe(later(9).toISOString());
  });
});

describe('CSV import/export', () => {
  it('importLeadsCSV skips an existing duplicate and an in-file duplicate, and reports errors', async () => {
    await mkLead({ name: 'Existing Person', phone: '91234567' });
    const csv = [
      'name,phone,email,intent,budgetMax,propertyTypes',
      'Dup Existing,+65 9123 4567,,buy,,', // row 1 -> dup of existing
      'Carol,81234567,carol@x.com,Rent,4k,condo;hdb', // row 2 ok
      'Carol Again,,CAROL@x.com,,,', // row 3 -> in-file dup by email
      ',98765432,,,,', // row 4 -> error (name)
      'Dan,71234567,,,,', // row 5 -> error (phone)
      'Eve,,,,,', // row 6 ok
    ].join('\n');
    const r = await svc.importLeadsCSV(db, csv, { now: later(1) });
    expect(r.imported).toBe(2);
    expect(r.skipped).toEqual([
      { row: 1, reason: 'Duplicate of Existing Person (phone)' },
      { row: 3, reason: 'Duplicate of Carol (email)' },
    ]);
    expect(r.errors.map((e) => e.row)).toEqual([4, 5]);
    const leads = await db.getAll('leads');
    expect(leads.map((x) => x.name).sort()).toEqual(['Carol', 'Eve', 'Existing Person']);
    const carol = leads.find((x) => x.name === 'Carol');
    expect(carol).toMatchObject({ intent: 'Rent', budgetMax: 4000, propertyTypes: ['Condo', 'HDB'], phoneNorm: '+6581234567' });
    const imp = (await db.getAll('activities')).filter((x) => x.type === 'import');
    expect(imp).toHaveLength(2); // one per imported record
    expect(carol.lastActivityAt).toBe(later(1).toISOString());
  });

  it('skipDuplicates:false imports them anyway', async () => {
    await mkLead({ name: 'Existing', phone: '91234567' });
    const r = await svc.importLeadsCSV(db, 'name,phone\nA,91234567\nB,91234567', { now: later(1), skipDuplicates: false });
    expect(r.imported).toBe(2);
    expect(r.skipped).toEqual([]);
    expect(await db.count('leads')).toBe(3);
  });

  it('exportLeadsCSV round-trips through import into a fresh DB', async () => {
    await mkLead({ name: 'Alice Tan', phone: '91234567', email: 'alice@x.com', intent: 'Buy', budgetMin: 800000, budgetMax: 1000000, minBedrooms: 3, propertyTypes: ['Condo', 'HDB'], temperature: 'Hot', remarks: 'Likes "sea" view,\nhigh floor', consentGiven: true, consentDate: '2026-12-01', consentMethod: 'WhatsApp', source: 'Referral' }, sg(2026, 11, 1, 10));
    const lost = await mkLead({ name: 'Bob Lee', phone: '+44 7700 900123', intent: 'Rent', budgetMax: 4000 }, sg(2026, 11, 2, 10));
    await svc.moveLeadStage(db, lost.id, 'Lost', { now: later(1), lostReason: 'Changed plans' });
    const csv = await svc.exportLeadsCSV(db);

    const db2 = await freshDB();
    try {
      const r = await svc.importLeadsCSV(db2, csv, { now: later(100) });
      expect(r).toEqual({ imported: 2, skipped: [], errors: [] });
      const fields = ['name', 'phone', 'phoneNorm', 'email', 'emailNorm', 'source', 'intent', 'budgetMin', 'budgetMax', 'minBedrooms',
        'propertyTypes', 'temperature', 'stage', 'lostReason', 'remarks', 'consentGiven', 'consentDate', 'consentMethod', 'createdAt'];
      const pick = (l) => Object.fromEntries(fields.map((f) => [f, l[f]]));
      const byName = (xs) => [...xs].sort((x, y) => x.name.localeCompare(y.name)).map(pick);
      expect(byName(await db2.getAll('leads'))).toEqual(byName(await db.getAll('leads')));
      expect(await svc.exportLeadsCSV(db2)).toBe(csv);
    } finally { db2.close(); }
  });

  it('importListingsCSV imports, logs import activities, reports errors; export round-trip', async () => {
    const csv = 'address,listingType,price,bedrooms,propertyType,status\n"1 Orchard Rd, #01-01",Sale,1.2m,3,Condo,Available\nBad,Sale,,2,,\n2 Bedok,Rent,3500,0,HDB,rented';
    const r = await svc.importListingsCSV(db, csv, { now: later(1) });
    expect(r.imported).toBe(2);
    expect(r.errors.map((e) => e.row)).toEqual([2]);
    expect((await db.getAll('activities')).filter((x) => x.type === 'import')).toHaveLength(2);
    const out = await svc.exportListingsCSV(db);
    const db2 = await freshDB();
    try {
      expect((await svc.importListingsCSV(db2, out, { now: later(2) })).imported).toBe(2);
      const addrs = (await db2.getAll('listings')).map((x) => x.address).sort();
      expect(addrs).toEqual(['1 Orchard Rd, #01-01', '2 Bedok']);
    } finally { db2.close(); }
  });
});

describe('settings, PIN, seed, templates, bundles', () => {
  it('setPin/clearPin require currentPin', async () => {
    await svc.setPin(db, '1234', {});
    let s = await getSettings(db);
    expect(s.pinHash).toMatch(/^[0-9a-f]{64}$/);
    await expect(svc.setPin(db, '5678', {})).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.setPin(db, '5678', { currentPin: '0000' })).rejects.toBeInstanceOf(ValidationError);
    await svc.setPin(db, '5678', { currentPin: '1234' });
    await expect(svc.clearPin(db, {})).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.clearPin(db, { currentPin: '1234' })).rejects.toBeInstanceOf(ValidationError);
    await svc.clearPin(db, { currentPin: '5678' });
    s = await getSettings(db);
    expect(s.pinHash).toBeNull();
    expect(s.pinSalt).toBeNull();
    await svc.setPin(db, '9999', {}); // no PIN now -> no current needed
    await expect(svc.setPin(db, '12', { currentPin: '9999' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('seedDefaults is idempotent (5 templates once)', async () => {
    await svc.seedDefaults(db, { now: NOW });
    await svc.seedDefaults(db, { now: NOW });
    const t = await db.getAll('templates');
    expect(t).toHaveLength(5);
    expect(t.every((x) => x.isDefault)).toBe(true);
    expect((await getSettings(db)).templatesSeeded).toBe(true);
    // deleting one does not re-seed
    await svc.deleteTemplate(db, t[0].id);
    await svc.seedDefaults(db, { now: NOW });
    expect(await db.count('templates')).toBe(4);
  });

  it('saveTemplate create and update', async () => {
    const t = await svc.saveTemplate(db, { name: 'Mine', body: 'Hi {{lead.name}}' }, { now: NOW });
    const u = await svc.saveTemplate(db, { id: t.id, body: 'Hello {{lead.firstName}}' }, { now: later(1) });
    expect(u).toMatchObject({ id: t.id, name: 'Mine', body: 'Hello {{lead.firstName}}' });
    await expect(svc.saveTemplate(db, { name: '', body: '' }, { now: NOW })).rejects.toBeInstanceOf(ValidationError);
  });

  it('markNotified appends and keeps last 200', async () => {
    await svc.markNotified(db, ['a', 'b']);
    await svc.markNotified(db, ['b', 'c']);
    expect((await getSettings(db)).notifiedKeys).toEqual(['a', 'b', 'c']);
    await svc.markNotified(db, Array.from({ length: 250 }, (_, i) => 'k' + i));
    const keys = (await getSettings(db)).notifiedKeys;
    expect(keys).toHaveLength(200);
    expect(keys[199]).toBe('k249');
  });

  it('eraseAllData clears every store', async () => {
    await mkListing();
    await mkLead();
    await svc.setPin(db, '1234', {});
    await svc.eraseAllData(db);
    for (const s of ['leads', 'listings', 'activities', 'settings']) expect(await db.count(s)).toBe(0);
  });

  it('getLeadBundle / getListingBundle include matches using settings tolerance', async () => {
    const l = await mkListing({ price: 1080000 });
    const a = await mkLead({ budgetMax: 1000000 });
    let b = await svc.getLeadBundle(db, a.id);
    expect(b.matches.map((m) => m.listing.id)).toEqual([l.id]);
    expect(b.activities[0].type).toBe('create');
    await svc.updateSettings(db, { matchTolerancePct: 5 });
    b = await svc.getLeadBundle(db, a.id);
    expect(b.matches).toEqual([]);
    const lb = await svc.getListingBundle(db, l.id);
    expect(lb.listing.id).toBe(l.id);
    expect(lb.matches).toEqual([]);
  });
});

describe('setRemarksForLeads', () => {
  it('replaces remarks on every lead in one batch and keeps the old remark on the timeline', async () => {
    const a = await mkLead({ name: 'A', phone: '91111111', remarks: 'Called, no answer' });
    const b = await mkLead({ name: 'B', phone: '92222222' });
    let res;
    const calls = await countBatches(async () => {
      res = await svc.setRemarksForLeads(db, [a.id, b.id], '  WhatsApped Resale Essentials 14 Dec ', { now: later(5) });
    });
    expect(calls).toHaveLength(1);
    expect(res.updated.map((l) => l.id)).toEqual([a.id, b.id]);
    for (const id of [a.id, b.id]) {
      const l = await db.get('leads', id);
      expect(l.remarks).toBe('WhatsApped Resale Essentials 14 Dec');
      expect(l.remarksUpdatedAt).toBe(later(5).toISOString());
      expect(l.stage).toBe('New');
    }
    const edit = (await acts({ leadId: a.id })).find((x) => x.type === 'edit');
    expect(edit.summary).toContain('Called, no answer');
    expect(edit.meta.bulk).toBe(true);
  });

  it('onlyEmpty keeps leads that already have remarks', async () => {
    const a = await mkLead({ name: 'A', phone: '91111111', remarks: 'Viewing booked' });
    const b = await mkLead({ name: 'B', phone: '92222222' });
    const res = await svc.setRemarksForLeads(db, [a.id, b.id], 'WhatsApped', { onlyEmpty: true, now: later(5) });
    expect(res.updated.map((l) => l.id)).toEqual([b.id]);
    expect(res.skipped.map((l) => l.id)).toEqual([a.id]);
    expect((await db.get('leads', a.id)).remarks).toBe('Viewing booked');
  });

  it('logWhatsApp logs a WhatsApp per lead and moves New leads to Contacted', async () => {
    const a = await mkLead({ name: 'A', phone: '91111111' });
    await svc.setRemarksForLeads(db, [a.id, 'gone'], 'WhatsApped', { logWhatsApp: true, whatsappSummary: 'WhatsApp sent (Resale Essentials)', now: later(5) });
    const l = await db.get('leads', a.id);
    expect(l.stage).toBe('Contacted');
    expect(l.remarks).toBe('WhatsApped');
    expect(l.lastActivityAt).toBe(later(5).toISOString());
    const types = (await acts({ leadId: a.id })).map((x) => x.type);
    expect(types).toEqual(expect.arrayContaining(['edit', 'whatsapp', 'stage']));
    const wa = (await acts({ leadId: a.id })).find((x) => x.type === 'whatsapp');
    expect(wa.summary).toBe('WhatsApp sent (Resale Essentials)');
  });

  it('rejects empty remarks and leaves unchanged leads alone', async () => {
    const a = await mkLead({ name: 'A', phone: '91111111', remarks: 'Same' });
    await expect(svc.setRemarksForLeads(db, [a.id], '   ')).rejects.toBeInstanceOf(ValidationError);
    const res = await svc.setRemarksForLeads(db, [a.id], 'Same', { now: later(5) });
    expect(res.updated).toEqual([]);
    expect(res.skipped.map((l) => l.id)).toEqual([a.id]);
  });
});
