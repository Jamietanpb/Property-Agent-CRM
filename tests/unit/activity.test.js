import { describe, it, expect } from 'vitest';
import { makeActivity, summarizeChanges, sortTimeline, ACTIVITY_LABELS, ACTIVITY_ICONS } from '../../app/js/core/activity.js';
import { ACTIVITY_TYPES, ValidationError } from '../../app/js/core/models.js';
import { NOW } from './helpers.js';

describe('makeActivity', () => {
  it('builds an activity with createdAt == at and default meta', () => {
    const a = makeActivity({ type: 'call', leadId: 'L', summary: 'Called' }, NOW);
    expect(a).toMatchObject({ type: 'call', leadId: 'L', listingId: null, viewingId: null, summary: 'Called', meta: {} });
    expect(a.at).toBe(NOW.toISOString());
    expect(a.createdAt).toBe(a.at);
    expect(a).not.toHaveProperty('updatedAt');
    expect(typeof a.id).toBe('string');
  });

  it('requires a link', () => {
    expect(() => makeActivity({ type: 'note', summary: 'x' }, NOW)).toThrow(ValidationError);
    expect(() => makeActivity({ type: 'note', viewingId: 'V', summary: 'x' }, NOW)).toThrow(ValidationError);
    expect(() => makeActivity({ type: 'note', listingId: 'S', summary: 'x' }, NOW)).not.toThrow();
  });

  it('requires a valid type', () => {
    expect(() => makeActivity({ type: 'sms', leadId: 'L', summary: 'x' }, NOW)).toThrow(ValidationError);
    for (const type of ACTIVITY_TYPES) expect(() => makeActivity({ type, leadId: 'L', summary: 'x' }, NOW)).not.toThrow();
  });

  it('copies meta (no aliasing)', () => {
    const meta = { auto: true };
    const a = makeActivity({ type: 'stage', leadId: 'L', summary: 'x', meta }, NOW);
    expect(a.meta).toEqual(meta);
    expect(a.meta).not.toBe(meta);
  });

  it('labels and icons cover every type', () => {
    for (const t of ACTIVITY_TYPES) {
      expect(ACTIVITY_LABELS[t], t).toBeTruthy();
      expect(ACTIVITY_ICONS[t], t).toBeTruthy();
    }
    expect(ACTIVITY_LABELS.call).toBe('Call');
    expect(ACTIVITY_LABELS.whatsapp).toBe('WhatsApp');
  });
});

describe('summarizeChanges', () => {
  it('formats money fields', () => {
    expect(summarizeChanges([
      { field: 'price', from: 1200000, to: 1150000 },
      { field: 'bedrooms', from: 3, to: 4 },
    ])).toBe('Edited: price S$1,200,000 → S$1,150,000; bedrooms 3 → 4');
    expect(summarizeChanges([{ field: 'budgetMax', from: null, to: 900000 }])).toBe('Edited: budgetMax — → S$900,000');
  });

  it('max 3 then +N more', () => {
    const changes = ['a', 'b', 'c', 'd', 'e'].map((f, i) => ({ field: f, from: i, to: i + 1 }));
    const s = summarizeChanges(changes);
    expect(s.startsWith('Edited: a 0 → 1; b 1 → 2; c 2 → 3')).toBe(true);
    expect(s).toContain('+2 more');
    expect(s).not.toContain('d 3');
    expect(summarizeChanges(changes.slice(0, 3))).not.toContain('more');
  });
});

describe('sortTimeline', () => {
  it('at desc then id, without mutating', () => {
    const acts = [
      { id: 'b', at: '2026-12-10T01:00:00.000Z' },
      { id: 'a', at: '2026-12-10T01:00:00.000Z' },
      { id: 'c', at: '2026-12-11T01:00:00.000Z' },
      { id: 'd', at: '2026-12-09T01:00:00.000Z' },
    ];
    const copy = [...acts];
    expect(sortTimeline(acts).map((x) => x.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(acts).toEqual(copy);
  });
});
