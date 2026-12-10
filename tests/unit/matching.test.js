import { describe, it, expect } from 'vitest';
import { evaluateMatch, matchListingsForLead, matchLeadsForListing } from '../../app/js/core/matching.js';
import { mkLead, mkListing } from './helpers.js';

// Base: budget 1,000,000 max, 3 beds min, Condo pref, Warm, Available
// -> 40 + 30 + 15 + 10 + 3 = 98
const baseLead = (o = {}) => mkLead({ budgetMin: 800000, budgetMax: 1000000, minBedrooms: 3, propertyTypes: ['Condo'], ...o });
const baseListing = (o = {}) => mkListing({ price: 1000000, bedrooms: 3, propertyType: 'Condo', ...o });

describe('evaluateMatch hard filters', () => {
  it('base case matches with full reasons', () => {
    const r = evaluateMatch(baseLead(), baseListing());
    expect(r.ok).toBe(true);
    expect(r.score).toBe(98);
    expect(r.reasons).toEqual(['Within budget', '3 bedrooms (wants 3+)', 'Condo matches preference']);
    expect(r.warnings).toEqual([]);
    expect(r.failures).toEqual([]);
  });

  it('Buy lead never matches a Rent listing (and vice versa)', () => {
    const r1 = evaluateMatch(mkLead({ intent: 'Buy' }), mkListing({ listingType: 'Rent', price: 3000 }));
    expect(r1.ok).toBe(false);
    expect(r1.score).toBe(0);
    expect(r1.failures).toContain('Intent mismatch (Buy vs Rent)');
    const r2 = evaluateMatch(mkLead({ intent: 'Rent' }), mkListing({ listingType: 'Sale' }));
    expect(r2.ok).toBe(false);
    expect(r2.failures).toEqual(['Intent mismatch (Buy vs Rent)']);
  });

  it('Rent lead matches Rent listing using monthly figures', () => {
    const r = evaluateMatch(mkLead({ intent: 'Rent', budgetMax: 4000 }), mkListing({ listingType: 'Rent', price: 3500 }));
    expect(r.ok).toBe(true);
    expect(r.reasons[0]).toBe('Within budget');
    const over = evaluateMatch(mkLead({ intent: 'Rent', budgetMax: 3000 }), mkListing({ listingType: 'Rent', price: 3300 }));
    expect(over.ok).toBe(true); // exactly 10% over
    expect(evaluateMatch(mkLead({ intent: 'Rent', budgetMax: 3000 }), mkListing({ listingType: 'Rent', price: 3301 })).ok).toBe(false);
  });

  it.each(['Won', 'Lost'])('%s lead excluded', (stage) => {
    const r = evaluateMatch(baseLead({ stage }), baseListing());
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['Lead is Won/Lost']);
  });

  it.each(['New', 'Contacted', 'Viewing', 'Offer'])('%s lead is active', (stage) => {
    expect(evaluateMatch(baseLead({ stage }), baseListing()).ok).toBe(true);
  });

  it('Sold/Rented listing excluded', () => {
    expect(evaluateMatch(baseLead(), baseListing({ status: 'Sold' })).failures).toEqual(['Listing not available']);
    const rented = evaluateMatch(mkLead({ intent: 'Rent' }), mkListing({ listingType: 'Rent', price: 3000, status: 'Rented' }));
    expect(rented.ok).toBe(false);
    expect(rented.failures).toEqual(['Listing not available']);
  });

  it('Under offer included with a warning and 10 fewer points', () => {
    const a = evaluateMatch(baseLead(), baseListing());
    const u = evaluateMatch(baseLead(), baseListing({ status: 'Under offer' }));
    expect(u.ok).toBe(true);
    expect(u.score).toBe(a.score - 10);
    expect(u.warnings).toContain('Under offer');
    expect(u.reasons[u.reasons.length - 1]).toBe('Under offer');
  });

  it('price exactly at budgetMax passes with 40 pts', () => {
    const r = evaluateMatch(mkLead({ budgetMax: 1000000, temperature: 'Cold' }), mkListing({ price: 1000000 }));
    expect(r.ok).toBe(true);
    // 40 budget + 10 no min beds + 5 any type + 10 available + 0 cold
    expect(r.score).toBe(65);
    expect(r.reasons[0]).toBe('Within budget');
  });

  it('9.9% over passes with 20 pts and reason text', () => {
    const r = evaluateMatch(mkLead({ budgetMax: 1000000, temperature: 'Cold' }), mkListing({ price: 1099000 }));
    expect(r.ok).toBe(true);
    expect(r.score).toBe(45);
    expect(r.reasons[0]).toBe('Over budget by 10% (within 10% tolerance)');
    expect(r.warnings).toContain('Over budget');
  });

  it('4% over reason text', () => {
    const r = evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1040000 }));
    expect(r.reasons[0]).toBe('Over budget by 4% (within 10% tolerance)');
  });

  it('exactly 10% over passes (float-safe), 10.1% over fails', () => {
    expect(evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1100000 })).ok).toBe(true);
    const r = evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1101000 }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['Over budget']);
  });

  it('tolerancePct 0 and custom tolerance', () => {
    expect(evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1000001 }), { tolerancePct: 0 }).ok).toBe(false);
    expect(evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1000000 }), { tolerancePct: 0 }).ok).toBe(true);
    const r = evaluateMatch(mkLead({ budgetMax: 1000000 }), mkListing({ price: 1150000 }), { tolerancePct: 20 });
    expect(r.ok).toBe(true);
    expect(r.reasons[0]).toBe('Over budget by 15% (within 20% tolerance)');
  });

  it('below budgetMin fails; at budgetMin passes', () => {
    const r = evaluateMatch(mkLead({ budgetMin: 800000 }), mkListing({ price: 799999 }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['Under minimum budget']);
    const ok = evaluateMatch(mkLead({ budgetMin: 800000 }), mkListing({ price: 800000 }));
    expect(ok.ok).toBe(true);
    expect(ok.reasons[0]).toBe('Within budget');
  });

  it('no budget -> 10 pts and reason', () => {
    const r = evaluateMatch(mkLead({ temperature: 'Cold' }), mkListing());
    expect(r.ok).toBe(true);
    expect(r.score).toBe(10 + 10 + 5 + 10);
    expect(r.reasons).toEqual(['No budget set', 'Bedrooms: no minimum', 'Any property type']);
  });

  it('bedrooms below min fails, equal/+1 -> 30, +2 -> 20', () => {
    const lead = mkLead({ minBedrooms: 3, temperature: 'Cold' });
    const fail = evaluateMatch(lead, mkListing({ bedrooms: 2 }));
    expect(fail.ok).toBe(false);
    expect(fail.failures).toEqual(['Not enough bedrooms']);
    const base = 10 + 5 + 10; // no budget, any type, available
    expect(evaluateMatch(lead, mkListing({ bedrooms: 3 })).score).toBe(base + 30);
    expect(evaluateMatch(lead, mkListing({ bedrooms: 4 })).score).toBe(base + 30);
    expect(evaluateMatch(lead, mkListing({ bedrooms: 5 })).score).toBe(base + 20);
    expect(evaluateMatch(lead, mkListing({ bedrooms: 4 })).reasons[1]).toBe('4 bedrooms (wants 3+)');
  });

  it('minBedrooms 0 is a set minimum (studio ok)', () => {
    const r = evaluateMatch(mkLead({ minBedrooms: 0 }), mkListing({ bedrooms: 0 }));
    expect(r.ok).toBe(true);
    expect(r.reasons[1]).not.toBe('Bedrooms: no minimum');
  });

  it('propertyTypes filter', () => {
    const lead = mkLead({ propertyTypes: ['HDB', 'Condo'] });
    expect(evaluateMatch(lead, mkListing({ propertyType: 'HDB' })).reasons).toContain('HDB matches preference');
    const f = evaluateMatch(lead, mkListing({ propertyType: 'Landed' }));
    expect(f.ok).toBe(false);
    expect(f.failures).toEqual(['Property type not preferred']);
    expect(evaluateMatch(lead, mkListing({ propertyType: null })).ok).toBe(false);
    expect(evaluateMatch(mkLead({ propertyTypes: [] }), mkListing({ propertyType: null })).ok).toBe(true);
  });

  it('temperature points 5/3/0', () => {
    const s = (temperature) => evaluateMatch(mkLead({ temperature }), mkListing()).score;
    expect(s('Hot') - s('Cold')).toBe(5);
    expect(s('Warm') - s('Cold')).toBe(3);
  });

  it('reports one failure string per failed filter, in order', () => {
    const r = evaluateMatch(
      mkLead({ stage: 'Lost', intent: 'Rent', budgetMax: 1000, budgetMin: 900, minBedrooms: 5, propertyTypes: ['HDB'] }),
      mkListing({ status: 'Sold', listingType: 'Sale', price: 2000000, bedrooms: 1, propertyType: 'Condo' }),
    );
    expect(r).toEqual({
      ok: false, score: 0, reasons: [], warnings: [],
      failures: ['Lead is Won/Lost', 'Listing not available', 'Intent mismatch (Buy vs Rent)', 'Over budget',
        'Not enough bedrooms', 'Property type not preferred'],
    });
    const u = evaluateMatch(mkLead({ budgetMin: 900 }), mkListing({ price: 100 }));
    expect(u.failures).toEqual(['Under minimum budget']);
  });

  it('score stays within 0–100 (max case)', () => {
    const r = evaluateMatch(baseLead({ temperature: 'Hot' }), baseListing());
    expect(r.score).toBe(100);
  });

  it('does not mutate inputs', () => {
    const lead = baseLead();
    const listing = baseListing();
    const l1 = JSON.stringify(lead);
    const l2 = JSON.stringify(listing);
    evaluateMatch(lead, listing);
    expect(JSON.stringify(lead)).toBe(l1);
    expect(JSON.stringify(listing)).toBe(l2);
  });
});

describe('matchListingsForLead / matchLeadsForListing', () => {
  it('only ok results; sorted by score desc then price asc', () => {
    const lead = mkLead({ budgetMax: 1000000, minBedrooms: 2 });
    const a = mkListing({ id: 'A', price: 900000, bedrooms: 2 }); // 40+30
    const b = mkListing({ id: 'B', price: 800000, bedrooms: 3 }); // 40+30, cheaper -> before A
    const c = mkListing({ id: 'C', price: 1050000, bedrooms: 2 }); // 20+30
    const d = mkListing({ id: 'D', price: 700000, bedrooms: 4 }); // 40+20
    const e = mkListing({ id: 'E', price: 700000, bedrooms: 1 }); // fails
    const f = mkListing({ id: 'F', price: 700000, bedrooms: 2, listingType: 'Rent' }); // fails
    const res = matchListingsForLead(lead, [a, b, c, d, e, f]);
    expect(res.map((r) => r.listing.id)).toEqual(['B', 'A', 'D', 'C']);
    expect(res[0]).toHaveProperty('score');
    expect(res[0]).toHaveProperty('reasons');
    expect(res[0]).toHaveProperty('warnings');
  });

  it('passes tolerance option through', () => {
    const lead = mkLead({ budgetMax: 1000000 });
    expect(matchListingsForLead(lead, [mkListing({ price: 1050000 })], { tolerancePct: 0 })).toEqual([]);
    expect(matchListingsForLead(lead, [mkListing({ price: 1050000 })], { tolerancePct: 10 })).toHaveLength(1);
  });

  it('lead matches for a listing: score desc, ties by updatedAt desc', () => {
    const listing = mkListing({ price: 1000000, bedrooms: 3 });
    const l1 = mkLead({ id: 'L1', temperature: 'Warm', updatedAt: '2026-12-01T00:00:00.000Z' });
    const l2 = mkLead({ id: 'L2', temperature: 'Warm', updatedAt: '2026-12-05T00:00:00.000Z' });
    const l3 = mkLead({ id: 'L3', temperature: 'Hot', updatedAt: '2026-11-01T00:00:00.000Z' });
    const l4 = mkLead({ id: 'L4', stage: 'Won' });
    const l5 = mkLead({ id: 'L5', intent: 'Rent' });
    const res = matchLeadsForListing(listing, [l1, l2, l3, l4, l5]);
    expect(res.map((r) => r.lead.id)).toEqual(['L3', 'L2', 'L1']);
  });

  it('symmetric: same pairs and scores in both directions', () => {
    const leads = [
      mkLead({ budgetMax: 1000000, minBedrooms: 3 }),
      mkLead({ intent: 'Rent', budgetMax: 4000 }),
      mkLead({ budgetMin: 1500000 }),
      mkLead({ propertyTypes: ['HDB'], temperature: 'Hot' }),
    ];
    const listings = [
      mkListing({ price: 950000, bedrooms: 3 }),
      mkListing({ price: 600000, bedrooms: 4, propertyType: 'HDB' }),
      mkListing({ listingType: 'Rent', price: 3800, bedrooms: 2 }),
      mkListing({ price: 2000000, bedrooms: 5, status: 'Under offer' }),
    ];
    const forward = new Map();
    for (const lead of leads) for (const m of matchListingsForLead(lead, listings)) forward.set(`${lead.id}|${m.listing.id}`, m.score);
    const backward = new Map();
    for (const listing of listings) for (const m of matchLeadsForListing(listing, leads)) backward.set(`${m.lead.id}|${listing.id}`, m.score);
    expect(forward.size).toBeGreaterThan(0);
    expect(Object.fromEntries(backward)).toEqual(Object.fromEntries(forward));
  });
});
