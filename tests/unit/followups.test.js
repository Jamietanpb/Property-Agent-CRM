import { describe, it, expect } from 'vitest';
import {
  isOverdue, isDueToday, followupsDue, followupFromFeedback, followupForNoShow, staleListings, isBackupDue,
  buildDashboard, digestLine, computeDueReminders,
} from '../../app/js/core/followups.js';
import { createViewing, DEFAULT_SETTINGS } from '../../app/js/core/models.js';
import { sg, NOW, DAY } from './helpers.js';

const fu = (dueAt, o = {}) => ({ id: 'f-' + Math.random(), title: 'T', status: 'open', leadId: 'L', listingId: null, dueAt: new Date(dueAt).toISOString(), ...o });

describe('due logic at day boundaries (local time)', () => {
  // NOW = Thu 10 Dec 2026 12:00 SGT
  it('23:59 yesterday is overdue; 00:00 today is due today', () => {
    expect(isOverdue(fu(sg(2026, 12, 9, 23, 59, 59, 999)), NOW)).toBe(true);
    expect(isDueToday(fu(sg(2026, 12, 9, 23, 59, 59, 999)), NOW)).toBe(false);
    expect(isOverdue(fu(sg(2026, 12, 10, 0, 0)), NOW)).toBe(false);
    expect(isDueToday(fu(sg(2026, 12, 10, 0, 0)), NOW)).toBe(true);
  });

  it('earlier today (past time) is due today, not overdue', () => {
    expect(isOverdue(fu(sg(2026, 12, 10, 9, 0)), NOW)).toBe(false);
    expect(isDueToday(fu(sg(2026, 12, 10, 9, 0)), NOW)).toBe(true);
  });

  it('23:59:59.999 today is due today; 00:00 tomorrow is upcoming', () => {
    expect(isDueToday(fu(sg(2026, 12, 10, 23, 59, 59, 999)), NOW)).toBe(true);
    const tmr = fu(sg(2026, 12, 11, 0, 0));
    expect(isDueToday(tmr, NOW)).toBe(false);
    expect(isOverdue(tmr, NOW)).toBe(false);
  });

  it('done follow-ups are excluded', () => {
    expect(isOverdue(fu(sg(2026, 12, 1), { status: 'done' }), NOW)).toBe(false);
    expect(isDueToday(fu(sg(2026, 12, 10, 9), { status: 'done' }), NOW)).toBe(false);
  });

  it('followupsDue groups and sorts by dueAt asc', () => {
    const a = fu(sg(2026, 12, 8), { id: 'a' });
    const b = fu(sg(2026, 12, 5), { id: 'b' });
    const c = fu(sg(2026, 12, 10, 18), { id: 'c' });
    const d = fu(sg(2026, 12, 10, 8), { id: 'd' });
    const e = fu(sg(2026, 12, 12), { id: 'e' });
    const f = fu(sg(2026, 12, 1), { id: 'f', status: 'done' });
    const r = followupsDue([a, b, c, d, e, f], NOW);
    expect(r.overdue.map((x) => x.id)).toEqual(['b', 'a']);
    expect(r.today.map((x) => x.id)).toEqual(['d', 'c']);
  });
});

describe('feedback / no-show follow-ups', () => {
  const viewing = createViewing({ leadId: 'L', listingId: 'S', startAt: sg(2026, 12, 10, 10).toISOString() }, NOW);

  it('followupFromFeedback', () => {
    const f = followupFromFeedback(viewing, { nextAction: 'Send floor plan', nextActionDueAt: sg(2026, 12, 12, 9).toISOString() }, NOW);
    expect(f).toMatchObject({
      title: 'Send floor plan', dueAt: sg(2026, 12, 12, 9).toISOString(), leadId: 'L', listingId: 'S',
      viewingId: viewing.id, source: 'feedback', status: 'open',
    });
  });

  it('followupForNoShow is due tomorrow 09:00 local', () => {
    const f = followupForNoShow(viewing, { address: '1 Orchard Rd' }, NOW);
    expect(f).toMatchObject({ title: 'Follow up no-show: 1 Orchard Rd', source: 'no-show', status: 'open', viewingId: viewing.id, leadId: 'L', listingId: 'S' });
    expect(f.dueAt).toBe('2026-12-11T01:00:00.000Z');
    // late at night: still next calendar day
    expect(followupForNoShow(viewing, { address: 'x' }, sg(2026, 12, 10, 23, 50)).dueAt).toBe('2026-12-11T01:00:00.000Z');
    // just after midnight
    expect(followupForNoShow(viewing, { address: 'x' }, sg(2026, 12, 11, 0, 5)).dueAt).toBe('2026-12-12T01:00:00.000Z');
    // month boundary
    expect(followupForNoShow(viewing, { address: 'x' }, sg(2026, 12, 31, 15)).dueAt).toBe(sg(2027, 1, 1, 9).toISOString());
  });
});

describe('staleListings (14-day rule)', () => {
  const L = (id, daysAgo, o = {}) => ({ id, status: 'Available', createdAt: '2026-01-01T00:00:00.000Z', lastActivityAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString(), ...o });

  it('13 vs exactly 14 vs 14d+1ms vs 15 days', () => {
    const exact14 = L('e14', 14);
    const just = { ...L('j', 14), lastActivityAt: new Date(NOW.getTime() - 14 * DAY - 1).toISOString() };
    const r = staleListings([L('d13', 13), exact14, just, L('d15', 15)], NOW);
    expect(r.map((x) => x.listing.id)).toEqual(['d15', 'j']);
    expect(r[0].daysSince).toBe(15);
    expect(r[1].daysSince).toBe(14);
  });

  it('uses createdAt when lastActivityAt is missing', () => {
    const a = { id: 'a', status: 'Available', createdAt: new Date(NOW.getTime() - 20 * DAY).toISOString() };
    const b = { id: 'b', status: 'Available', createdAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), lastActivityAt: null };
    expect(staleListings([a, b], NOW).map((x) => x.listing.id)).toEqual(['a']);
  });

  it('lastActivityAt takes precedence over an old createdAt', () => {
    expect(staleListings([L('x', 1, { createdAt: '2020-01-01T00:00:00.000Z' })], NOW)).toEqual([]);
  });

  it('ignores Sold/Rented; includes Under offer', () => {
    const r = staleListings([L('s', 30, { status: 'Sold' }), L('r', 30, { status: 'Rented' }), L('u', 30, { status: 'Under offer' })], NOW);
    expect(r.map((x) => x.listing.id)).toEqual(['u']);
  });

  it('custom staleDays and oldest first', () => {
    const r = staleListings([L('a', 8), L('b', 30), L('c', 6)], NOW, 7);
    expect(r.map((x) => x.listing.id)).toEqual(['b', 'a']);
    expect(r.map((x) => x.daysSince)).toEqual([30, 8]);
  });
});

describe('isBackupDue', () => {
  it('never backed up: due only when data exists', () => {
    expect(isBackupDue({ lastBackupAt: null }, { leads: 0, listings: 0 }, NOW)).toEqual({ due: false, daysSince: null });
    expect(isBackupDue({ lastBackupAt: null }, { leads: 1, listings: 0 }, NOW)).toEqual({ due: true, daysSince: null });
    expect(isBackupDue({ lastBackupAt: null }, { leads: 0, listings: 2 }, NOW).due).toBe(true);
  });
  it('backupReminderDays boundary (default 7)', () => {
    const ago = (d, extra = 0) => new Date(NOW.getTime() - d * DAY - extra).toISOString();
    expect(isBackupDue({ lastBackupAt: ago(6) }, {}, NOW)).toEqual({ due: false, daysSince: 6 });
    expect(isBackupDue({ lastBackupAt: ago(7, -1) }, {}, NOW).due).toBe(false);
    expect(isBackupDue({ lastBackupAt: ago(7) }, {}, NOW)).toEqual({ due: true, daysSince: 7 });
    expect(isBackupDue({ lastBackupAt: ago(3), backupReminderDays: 3 }, {}, NOW).due).toBe(true);
  });
});

describe('digestLine', () => {
  it('full line with pluralisation', () => {
    expect(digestLine({ viewingsToday: 2, overdue: 1, dueToday: 2, stale: 1 })).toBe('2 viewings today · 3 follow-ups due (1 overdue) · 1 stale listing');
    expect(digestLine({ viewingsToday: 1, overdue: 0, dueToday: 1, stale: 2 })).toBe('1 viewing today · 1 follow-up due · 2 stale listings');
  });
  it('omits zero parts; all zero -> All clear today', () => {
    expect(digestLine({ viewingsToday: 0, overdue: 2, dueToday: 0, stale: 0 })).toBe('2 follow-ups due (2 overdue)');
    expect(digestLine({ viewingsToday: 3 })).toBe('3 viewings today');
    expect(digestLine({ viewingsToday: 0, overdue: 0, dueToday: 0, stale: 0 })).toBe('All clear today');
    expect(digestLine({})).toBe('All clear today');
  });
});

describe('buildDashboard', () => {
  const lead = { id: 'L1', name: 'Alice Tan' };
  const listing = { id: 'S1', address: '1 Orchard Rd', status: 'Available', createdAt: NOW.toISOString(), lastActivityAt: NOW.toISOString() };
  const staleListing = { id: 'S2', address: '2 Old Rd', status: 'Available', createdAt: '2026-01-01T00:00:00.000Z', lastActivityAt: new Date(NOW.getTime() - 20 * DAY).toISOString() };
  const mkV = (startAt, o = {}) => ({ ...createViewing({ leadId: 'L1', listingId: 'S1', startAt: startAt.toISOString() }, NOW), ...o });

  it('composes all sections; deleted lead/listing -> null', () => {
    const vToday = mkV(sg(2026, 12, 10, 15));
    const vTodayDone = mkV(sg(2026, 12, 10, 9), { outcome: 'Done' });
    const vTodayCancelled = mkV(sg(2026, 12, 10, 16), { outcome: 'Cancelled' });
    const vPendingPast = mkV(sg(2026, 12, 8, 10));
    const vDeletedLead = mkV(sg(2026, 12, 10, 18), { leadId: 'gone', listingId: 'gone2' });
    const fOver = fu(sg(2026, 12, 7, 9), { id: 'over', leadId: 'gone' });
    const fToday = fu(sg(2026, 12, 10, 17), { id: 'today', leadId: 'L1', listingId: 'S1' });
    const fUp = fu(sg(2026, 12, 15), { id: 'up' });
    const dash = buildDashboard({
      leads: [lead], listings: [listing, staleListing],
      viewings: [vToday, vTodayDone, vTodayCancelled, vPendingPast, vDeletedLead],
      followups: [fOver, fToday, fUp],
      settings: { ...DEFAULT_SETTINGS },
    }, NOW);

    expect(dash.todayViewings.map((x) => x.viewing.id)).toEqual([vTodayDone.id, vToday.id, vDeletedLead.id]);
    expect(dash.todayViewings[1].lead).toBe(lead);
    expect(dash.todayViewings[1].listing).toBe(listing);
    expect(dash.todayViewings[2].lead).toBeNull();
    expect(dash.todayViewings[2].listing).toBeNull();
    expect(dash.pendingOutcomes.map((x) => x.viewing.id)).toEqual([vPendingPast.id]);
    expect(dash.overdue).toHaveLength(1);
    expect(dash.overdue[0]).toMatchObject({ lead: null, listing: null, daysOverdue: 3 });
    expect(dash.dueToday.map((x) => x.followup.id)).toEqual(['today']);
    expect(dash.dueToday[0].lead).toBe(lead);
    expect(dash.stale.map((x) => x.listing.id)).toEqual(['S2']);
    expect(dash.stale[0].daysSince).toBe(20);
    expect(dash.backup).toEqual({ due: true, daysSince: null });
    expect(dash.digest.counts).toEqual({ viewingsToday: 3, overdue: 1, dueToday: 1, stale: 1, pendingOutcomes: 1 });
    expect(dash.digest.line).toBe('3 viewings today · 2 follow-ups due (1 overdue) · 1 stale listing');
  });

  it('respects settings.staleDays', () => {
    const d = buildDashboard({ listings: [staleListing], settings: { staleDays: 30 } }, NOW);
    expect(d.stale).toEqual([]);
  });

  it('empty input -> All clear today', () => {
    const d = buildDashboard({}, NOW);
    expect(d.digest.line).toBe('All clear today');
    expect(d.backup.due).toBe(false);
  });
});

describe('computeDueReminders', () => {
  const leads = [{ id: 'L1', name: 'Alice Tan' }];
  const listings = [{ id: 'S1', address: '1 Orchard Rd', status: 'Sold', createdAt: NOW.toISOString() }];
  const vAt = (d) => createViewing({ leadId: 'L1', listingId: 'S1', startAt: d.toISOString() }, NOW);
  const settings = { ...DEFAULT_SETTINGS };

  it('viewing within 60 min -> reminder with title and body', () => {
    const v = vAt(sg(2026, 12, 10, 12, 45));
    const r = computeDueReminders({ viewings: [v], leads, listings, settings }, NOW);
    const item = r.find((x) => x.key === `viewing:${v.id}`);
    expect(item).toMatchObject({ title: 'Viewing at 12:45 pm', body: 'Alice Tan · 1 Orchard Rd' });
    expect(item.tag).toBeTruthy();
  });

  it('boundaries: exactly 60 min before -> yes; 61 min before -> no; at start -> no; non-Scheduled -> no', () => {
    const keys = (v, now) => computeDueReminders({ viewings: [v], leads, listings, settings }, now).map((x) => x.key);
    const v = vAt(sg(2026, 12, 10, 15, 0));
    expect(keys(v, sg(2026, 12, 10, 14, 0))).toContain(`viewing:${v.id}`);
    expect(keys(v, sg(2026, 12, 10, 13, 59))).not.toContain(`viewing:${v.id}`);
    expect(keys(v, sg(2026, 12, 10, 15, 0))).not.toContain(`viewing:${v.id}`);
    expect(keys(v, sg(2026, 12, 10, 15, 10))).not.toContain(`viewing:${v.id}`);
    expect(keys({ ...v, outcome: 'Cancelled' }, sg(2026, 12, 10, 14, 30))).not.toContain(`viewing:${v.id}`);
  });

  it('honours settings.viewingReminderMinutes', () => {
    const v = vAt(sg(2026, 12, 10, 13, 30));
    const r = computeDueReminders({ viewings: [v], leads, listings, settings: { ...settings, viewingReminderMinutes: 120 } }, NOW);
    expect(r.map((x) => x.key)).toContain(`viewing:${v.id}`);
  });

  it('one followups key per day; title count; body has first 3 titles', () => {
    const followups = [
      fu(sg(2026, 12, 8), { title: 'A' }), fu(sg(2026, 12, 10, 9), { title: 'B' }),
      fu(sg(2026, 12, 10, 18), { title: 'C' }), fu(sg(2026, 12, 10, 19), { title: 'D' }),
      fu(sg(2026, 12, 20), { title: 'Later' }),
    ];
    const r = computeDueReminders({ followups, leads, listings, settings }, NOW);
    const f = r.filter((x) => x.key.startsWith('followups:'));
    expect(f).toHaveLength(1);
    expect(f[0].key).toBe('followups:2026-12-10');
    expect(f[0].title).toBe('4 follow-ups due');
    expect(f[0].body).toContain('A');
    expect(f[0].body).toContain('B');
    expect(f[0].body).toContain('C');
    expect(f[0].body).not.toContain('D');
    // already notified today -> not repeated
    const again = computeDueReminders({ followups, leads, listings, settings: { ...settings, notifiedKeys: ['followups:2026-12-10'] } }, sg(2026, 12, 10, 18));
    expect(again.filter((x) => x.key.startsWith('followups:'))).toEqual([]);
    // next day -> new key
    const next = computeDueReminders({ followups, leads, listings, settings: { ...settings, notifiedKeys: ['followups:2026-12-10'] } }, sg(2026, 12, 11, 8));
    expect(next.map((x) => x.key)).toContain('followups:2026-12-11');
  });

  it('no followups key when none due', () => {
    const r = computeDueReminders({ followups: [fu(sg(2026, 12, 20))], settings }, NOW);
    expect(r.some((x) => x.key.startsWith('followups:'))).toBe(false);
  });

  it('digest once per day, excludes notified keys', () => {
    const v = vAt(sg(2026, 12, 10, 12, 30));
    const r1 = computeDueReminders({ viewings: [v], leads, listings, settings }, NOW);
    const d = r1.find((x) => x.key === 'digest:2026-12-10');
    expect(d).toBeTruthy();
    expect(d.title.startsWith('Today')).toBe(true);
    expect(d.body).toBe('1 viewing today');
    const r2 = computeDueReminders({ viewings: [v], leads, listings, settings: { ...settings, notifiedKeys: r1.map((x) => x.key) } }, NOW);
    expect(r2).toEqual([]);
  });
});
