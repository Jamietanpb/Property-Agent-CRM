import { describe, it, expect } from 'vitest';
import {
  viewingWindow, overlaps, findConflicts, applyOutcome, applyFeedback, validateFeedback, needsOutcome,
  viewingsOnDay, upcomingViewings,
} from '../../app/js/core/viewings.js';
import { createViewing, ValidationError } from '../../app/js/core/models.js';
import { sg, NOW } from './helpers.js';

const at = (h, m = 0, d = 14) => sg(2026, 12, d, h, m).toISOString();
const v = (startAt, durationMin = 30, o = {}) => createViewing({ leadId: 'L', listingId: 'S', startAt, durationMin, ...o }, NOW);

describe('viewingWindow / overlaps', () => {
  it('uses endAt if present else startAt + durationMin (default 30)', () => {
    const a = v(at(15));
    expect(viewingWindow(a)).toEqual({ start: Date.parse(at(15)), end: Date.parse(at(15, 30)) });
    expect(viewingWindow({ startAt: at(15) })).toEqual({ start: Date.parse(at(15)), end: Date.parse(at(15, 30)) });
    expect(viewingWindow({ startAt: at(15), durationMin: 60 }).end).toBe(Date.parse(at(16)));
  });

  it('partial, contained and identical overlaps are true', () => {
    expect(overlaps(v(at(15), 60), v(at(15, 30), 60))).toBe(true); // partial
    expect(overlaps(v(at(15, 30), 60), v(at(15), 60))).toBe(true); // partial reversed
    expect(overlaps(v(at(15), 120), v(at(15, 30), 15))).toBe(true); // contained
    expect(overlaps(v(at(15, 30), 15), v(at(15), 120))).toBe(true); // contains
    expect(overlaps(v(at(15)), v(at(15)))).toBe(true); // identical
  });

  it('touching edges are not a conflict; disjoint is not', () => {
    expect(overlaps(v(at(15), 30), v(at(15, 30), 30))).toBe(false);
    expect(overlaps(v(at(15, 30), 30), v(at(15), 30))).toBe(false);
    expect(overlaps(v(at(15)), v(at(17)))).toBe(false);
    expect(overlaps(v(at(15), 30), v(at(15, 29), 30))).toBe(true); // 1 minute overlap
  });
});

describe('findConflicts', () => {
  it('only Scheduled others, across all listings and leads, sorted by start', () => {
    const cand = v(at(15), 60);
    const a = v(at(15, 45), 30, { leadId: 'other', listingId: 'other' });
    const b = v(at(14, 30), 45);
    const done = { ...v(at(15)), outcome: 'Done' };
    const cancelled = { ...v(at(15)), outcome: 'Cancelled' };
    const noShow = { ...v(at(15)), outcome: 'No-show' };
    const resched = { ...v(at(15)), outcome: 'Rescheduled' };
    const touching = v(at(16));
    const r = findConflicts(cand, [a, done, cancelled, noShow, resched, touching, b]);
    expect(r.map((x) => x.id)).toEqual([b.id, a.id]);
  });

  it('ignores itself (same id)', () => {
    const a = v(at(15));
    expect(findConflicts(a, [a])).toEqual([]);
    expect(findConflicts({ ...a, startAt: at(15, 10), endAt: at(15, 40) }, [a])).toEqual([]);
  });

  it('a candidate without id is checked against everything', () => {
    const a = v(at(15));
    expect(findConflicts({ startAt: at(15, 10), durationMin: 30 }, [a])).toHaveLength(1);
  });
});

describe('applyOutcome', () => {
  it.each(['Done', 'No-show', 'Cancelled'])('Scheduled -> %s', (outcome) => {
    const s = v(at(15));
    const r = applyOutcome(s, outcome, { now: NOW });
    expect(r.viewing.outcome).toBe(outcome);
    expect(r.viewing.outcomeAt).toBe(NOW.toISOString());
    expect(r.newViewing).toBeNull();
    expect(s.outcome).toBe('Scheduled'); // pure
  });

  it('Done <-> No-show corrections allowed', () => {
    const d = applyOutcome(v(at(15)), 'Done', { now: NOW }).viewing;
    const n = applyOutcome(d, 'No-show', { now: NOW }).viewing;
    expect(n.outcome).toBe('No-show');
    expect(applyOutcome(n, 'Done', { now: NOW }).viewing.outcome).toBe('Done');
  });

  it('invalid transitions throw', () => {
    const done = applyOutcome(v(at(15)), 'Done', { now: NOW }).viewing;
    const cancelled = applyOutcome(v(at(15)), 'Cancelled', { now: NOW }).viewing;
    const noShow = applyOutcome(v(at(15)), 'No-show', { now: NOW }).viewing;
    expect(() => applyOutcome(done, 'Cancelled', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(done, 'Rescheduled', { now: NOW, newStartAt: at(17) })).toThrow(ValidationError);
    expect(() => applyOutcome(cancelled, 'Done', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(noShow, 'Cancelled', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(done, 'Scheduled', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(v(at(15)), 'Scheduled', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(v(at(15)), 'Bogus', { now: NOW })).toThrow(ValidationError);
  });

  it('Rescheduled requires newStartAt', () => {
    expect(() => applyOutcome(v(at(15)), 'Rescheduled', { now: NOW })).toThrow(ValidationError);
    expect(() => applyOutcome(v(at(15)), 'Rescheduled', { now: NOW, newStartAt: '' })).toThrow(ValidationError);
  });

  it('Rescheduled produces linked viewings with same lead, listing and duration', () => {
    const s = v(at(15), 45);
    const { viewing, newViewing } = applyOutcome(s, 'Rescheduled', { now: NOW, newStartAt: at(10, 0, 16) });
    expect(viewing.outcome).toBe('Rescheduled');
    expect(viewing.rescheduledToId).toBe(newViewing.id);
    expect(newViewing.rescheduledFromId).toBe(s.id);
    expect(newViewing.id).not.toBe(s.id);
    expect(newViewing.outcome).toBe('Scheduled');
    expect(newViewing.leadId).toBe('L');
    expect(newViewing.listingId).toBe('S');
    expect(newViewing.durationMin).toBe(45);
    expect(newViewing.startAt).toBe(at(10, 0, 16));
    expect(newViewing.endAt).toBe(at(10, 45, 16));
  });
});

describe('feedback', () => {
  const fb = { rating: 4, objections: 'Noisy', nextAction: ' Send comparables ', nextActionDueAt: at(9, 0, 15), notes: '' };

  it('validateFeedback: rating 0/6/non-integer, empty nextAction, missing due', () => {
    expect(validateFeedback(fb).ok).toBe(true);
    expect(validateFeedback({ ...fb, rating: 0 }).errors.rating).toBeTruthy();
    expect(validateFeedback({ ...fb, rating: 6 }).errors.rating).toBeTruthy();
    expect(validateFeedback({ ...fb, rating: 3.5 }).errors.rating).toBeTruthy();
    expect(validateFeedback({ ...fb, rating: undefined }).errors.rating).toBeTruthy();
    expect(validateFeedback({ ...fb, nextAction: '   ' }).errors.nextAction).toBeTruthy();
    expect(validateFeedback({ ...fb, nextActionDueAt: undefined }).errors.nextActionDueAt).toBeTruthy();
    expect(validateFeedback({ ...fb, nextActionDueAt: 'garbage' }).errors.nextActionDueAt).toBeTruthy();
    expect(validateFeedback({ ...fb, rating: 1 }).ok).toBe(true);
    expect(validateFeedback({ ...fb, rating: 5 }).ok).toBe(true);
  });

  it('applyFeedback auto-sets Done from Scheduled and stores trimmed fields', () => {
    const s = v(at(15));
    const r = applyFeedback(s, fb, NOW);
    expect(r.outcome).toBe('Done');
    expect(r.outcomeAt).toBe(NOW.toISOString());
    expect(r.feedback).toEqual({
      rating: 4, objections: 'Noisy', nextAction: 'Send comparables', nextActionDueAt: at(9, 0, 15), notes: null,
      recordedAt: NOW.toISOString(),
    });
    expect(s.feedback).toBeNull();
  });

  it('applyFeedback on Done keeps Done; rejects No-show/Cancelled/Rescheduled', () => {
    const done = applyOutcome(v(at(15)), 'Done', { now: NOW }).viewing;
    expect(applyFeedback(done, fb, NOW).outcome).toBe('Done');
    for (const o of ['No-show', 'Cancelled']) {
      const x = applyOutcome(v(at(15)), o, { now: NOW }).viewing;
      expect(() => applyFeedback(x, fb, NOW)).toThrow(ValidationError);
    }
    const r = applyOutcome(v(at(15)), 'Rescheduled', { now: NOW, newStartAt: at(17) }).viewing;
    expect(() => applyFeedback(r, fb, NOW)).toThrow(ValidationError);
  });

  it('applyFeedback throws on invalid feedback', () => {
    expect(() => applyFeedback(v(at(15)), { ...fb, rating: 6 }, NOW)).toThrow(ValidationError);
  });
});

describe('needsOutcome / viewingsOnDay / upcomingViewings', () => {
  it('needsOutcome: Scheduled and endAt < now', () => {
    const x = v(at(11, 0, 10)); // 11:00-11:30 on 10 Dec, NOW is 12:00
    expect(needsOutcome(x, NOW)).toBe(true);
    expect(needsOutcome(x, sg(2026, 12, 10, 11, 30))).toBe(false); // endAt == now
    expect(needsOutcome(x, sg(2026, 12, 10, 11, 15))).toBe(false);
    expect(needsOutcome({ ...x, outcome: 'Done' }, NOW)).toBe(false);
  });

  it('viewingsOnDay excludes Rescheduled/Cancelled and sorts by time', () => {
    const a = v(at(15, 0, 10));
    const b = v(at(9, 0, 10));
    const c = { ...v(at(10, 0, 10)), outcome: 'Cancelled' };
    const d = { ...v(at(11, 0, 10)), outcome: 'Rescheduled' };
    const e = { ...v(at(12, 0, 10)), outcome: 'Done' };
    const f = v(at(0, 30, 11)); // tomorrow
    const g = v(at(23, 59, 9)); // yesterday
    expect(viewingsOnDay([a, b, c, d, e, f, g], NOW).map((x) => x.id)).toEqual([b.id, e.id, a.id]);
  });

  it('upcomingViewings: Scheduled, startAt >= now, ascending', () => {
    const past = v(at(11, 0, 10));
    const nowV = v(NOW.toISOString());
    const later = v(at(9, 0, 12));
    const soon = v(at(15, 0, 10));
    const cancelled = { ...v(at(16, 0, 10)), outcome: 'Cancelled' };
    expect(upcomingViewings([later, past, cancelled, soon, nowV], NOW).map((x) => x.id)).toEqual([nowV.id, soon.id, later.id]);
  });
});
