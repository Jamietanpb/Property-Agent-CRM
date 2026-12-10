import { describe, it, expect } from 'vitest';
import { STAGE_ORDER, isActiveLead, validateStageMove, moveStage, autoStageFor, groupByStage } from '../../app/js/core/pipeline.js';
import { STAGES, ValidationError } from '../../app/js/core/models.js';
import { mkLead, NOW } from './helpers.js';

const lead = (o = {}) => mkLead({ stageHistory: [{ stage: 'New', at: '2026-12-01T00:00:00.000Z', reason: null }], lostReason: null, ...o });

describe('pipeline', () => {
  it('STAGE_ORDER is the board order', () => {
    expect(STAGE_ORDER).toEqual(['New', 'Contacted', 'Viewing', 'Offer', 'Won', 'Lost']);
    expect(STAGE_ORDER).toEqual(STAGES);
  });

  it('isActiveLead', () => {
    expect(isActiveLead(lead({ stage: 'Offer' }))).toBe(true);
    expect(isActiveLead(lead({ stage: 'Won' }))).toBe(false);
    expect(isActiveLead(lead({ stage: 'Lost' }))).toBe(false);
  });

  it('move to Lost without a reason throws', () => {
    expect(() => moveStage(lead({ stage: 'Viewing' }), 'Lost', { now: NOW })).toThrow(ValidationError);
    try {
      moveStage(lead({ stage: 'Viewing' }), 'Lost', { lostReason: '   ', now: NOW });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect(e.errors).toEqual({ lostReason: 'Lost reason is required' });
    }
    expect(validateStageMove(lead(), 'Lost', {}).ok).toBe(false);
  });

  it('move to Lost with a reason stores lostReason and history, and summary', () => {
    const before = lead({ stage: 'Viewing' });
    const snapshot = JSON.stringify(before);
    const r = moveStage(before, 'Lost', { lostReason: '  Budget mismatch ', now: NOW });
    expect(r.changed).toBe(true);
    expect(r.lead.stage).toBe('Lost');
    expect(r.lead.lostReason).toBe('Budget mismatch');
    expect(r.lead.stageChangedAt).toBe(NOW.toISOString());
    expect(r.lead.stageHistory).toHaveLength(2);
    expect(r.lead.stageHistory[1]).toEqual({ stage: 'Lost', at: NOW.toISOString(), reason: 'Budget mismatch' });
    expect(r.summary).toBe('Stage: Viewing → Lost — Budget mismatch');
    expect(JSON.stringify(before)).toBe(snapshot); // pure
  });

  it('reopen from Lost clears lostReason', () => {
    const lost = moveStage(lead({ stage: 'Viewing' }), 'Lost', { lostReason: 'Other', now: NOW }).lead;
    const r = moveStage(lost, 'Contacted', { now: NOW });
    expect(r.lead.lostReason).toBeNull();
    expect(r.lead.stage).toBe('Contacted');
    expect(r.lead.stageHistory).toHaveLength(3);
    expect(r.summary).toBe('Stage: Lost → Contacted');
  });

  it('non-Lost moves ignore a supplied lostReason', () => {
    const r = moveStage(lead(), 'Contacted', { lostReason: 'whatever', now: NOW });
    expect(r.lead.lostReason).toBeNull();
    expect(r.summary).toBe('Stage: New → Contacted');
  });

  it('any stage can move to any other (manual), including backwards', () => {
    for (const from of STAGES) {
      for (const to of STAGES) {
        if (from === to) continue;
        const l = lead({ stage: from, lostReason: from === 'Lost' ? 'x' : null });
        const r = moveStage(l, to, { lostReason: 'Other', now: NOW });
        expect(r.changed).toBe(true);
        expect(r.lead.stage).toBe(to);
      }
    }
  });

  it('same-stage move is a no-op', () => {
    const l = lead({ stage: 'Contacted' });
    const r = moveStage(l, 'Contacted', { now: NOW });
    expect(r).toEqual({ lead: l, changed: false, summary: null });
  });

  it('invalid stage rejected', () => {
    expect(() => moveStage(lead(), 'Bogus', { now: NOW })).toThrow(ValidationError);
  });

  it('autoStageFor matrix', () => {
    const expected = {
      contacted: { New: 'Contacted', Contacted: null, Viewing: null, Offer: null, Won: null, Lost: null },
      viewing_scheduled: { New: 'Viewing', Contacted: 'Viewing', Viewing: null, Offer: null, Won: null, Lost: null },
    };
    for (const [event, row] of Object.entries(expected)) {
      for (const [stage, to] of Object.entries(row)) {
        expect(autoStageFor(lead({ stage }), event), `${stage} + ${event}`).toBe(to);
      }
    }
    expect(autoStageFor(lead(), 'something_else')).toBeNull();
  });

  it('groupByStage ordering: Hot > Warm > Cold, then updatedAt desc', () => {
    const leads = [
      lead({ id: 'w-old', stage: 'New', temperature: 'Warm', updatedAt: '2026-12-01T00:00:00.000Z' }),
      lead({ id: 'c', stage: 'New', temperature: 'Cold', updatedAt: '2026-12-09T00:00:00.000Z' }),
      lead({ id: 'w-new', stage: 'New', temperature: 'Warm', updatedAt: '2026-12-05T00:00:00.000Z' }),
      lead({ id: 'h', stage: 'New', temperature: 'Hot', updatedAt: '2026-11-01T00:00:00.000Z' }),
      lead({ id: 'lost', stage: 'Lost', lostReason: 'x' }),
    ];
    const g = groupByStage(leads);
    expect(Object.keys(g)).toEqual(STAGES);
    expect(g.New.map((l) => l.id)).toEqual(['h', 'w-new', 'w-old', 'c']);
    expect(g.Lost.map((l) => l.id)).toEqual(['lost']);
    expect(g.Contacted).toEqual([]);
  });
});
