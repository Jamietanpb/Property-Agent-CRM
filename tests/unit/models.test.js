import { describe, it, expect } from 'vitest';
import {
  createLead, validateLead, updateLeadFields, createListing, validateListing, updateListingFields,
  createViewing, validateViewing, createFollowup, createTemplate, diffFields, ValidationError, uid,
  DEFAULT_SETTINGS, INTENT_TO_LISTING_TYPE, STAGES, ACTIVITY_TYPES, LEAD_SOURCES,
} from '../../app/js/core/models.js';
import { NOW } from './helpers.js';

const errorsOf = (fn) => {
  try { fn(); } catch (e) { expect(e).toBeInstanceOf(ValidationError); expect(e.name).toBe('ValidationError'); return e.errors; }
  throw new Error('expected ValidationError');
};

describe('enums and defaults', () => {
  it('match the spec', () => {
    expect(INTENT_TO_LISTING_TYPE).toEqual({ Buy: 'Sale', Rent: 'Rent' });
    expect(STAGES).toEqual(['New', 'Contacted', 'Viewing', 'Offer', 'Won', 'Lost']);
    expect(ACTIVITY_TYPES).toHaveLength(14);
    expect(LEAD_SOURCES).toContain('PropertyGuru');
    expect(LEAD_SOURCES).toContain('Door Knock Lead');
    expect(DEFAULT_SETTINGS).toMatchObject({ matchTolerancePct: 10, defaultViewingMinutes: 30, staleDays: 14, pinIterations: 1000, backupReminderDays: 7 });
  });
  it('uid is unique', () => {
    expect(uid()).not.toBe(uid());
  });
});

describe('createLead', () => {
  it('applies defaults', () => {
    const l = createLead({ name: '  Alice Tan ' }, NOW);
    expect(l.name).toBe('Alice Tan');
    expect(l.stage).toBe('New');
    expect(l.temperature).toBe('Warm');
    expect(l.intent).toBe('Buy');
    expect(l.propertyTypes).toEqual([]);
    expect(l.consentGiven).toBe(false);
    expect(l.stageHistory).toEqual([{ stage: 'New', at: NOW.toISOString(), reason: null }]);
    expect(l.stageChangedAt).toBe(NOW.toISOString());
    expect(l.createdAt).toBe(NOW.toISOString());
    expect(l.updatedAt).toBe(NOW.toISOString());
    expect(l.lastActivityAt).toBe(NOW.toISOString());
    expect(typeof l.id).toBe('string');
  });

  it("converts '' to null and never stores undefined", () => {
    const l = createLead({ name: 'A', phone: '', email: '  ', remarks: '', budgetMin: '', source: '' }, NOW);
    for (const k of ['phone', 'phoneNorm', 'email', 'emailNorm', 'remarks', 'budgetMin', 'budgetMax', 'source', 'minBedrooms', 'lostReason']) {
      expect(l[k], k).toBeNull();
    }
    expect(Object.values(l).includes(undefined)).toBe(false);
  });

  it('normalises phone and email and coerces numbers', () => {
    const l = createLead({ name: 'A', phone: '9123 4567', email: ' A@X.COM ', budgetMax: 'S$1.2m', budgetMin: '800,000', minBedrooms: '3' }, NOW);
    expect(l.phone).toBe('9123 4567');
    expect(l.phoneNorm).toBe('+6591234567');
    expect(l.emailNorm).toBe('a@x.com');
    expect(l.budgetMax).toBe(1200000);
    expect(l.budgetMin).toBe(800000);
    expect(l.minBedrooms).toBe(3);
  });

  it('required errors', () => {
    const e = errorsOf(() => createLead({}, NOW));
    expect(e.name).toBe('Name is required');
    expect(errorsOf(() => createLead({ name: '   ' }, NOW)).name).toBeTruthy();
  });

  it('budgetMin > budgetMax error', () => {
    const e = errorsOf(() => createLead({ name: 'A', budgetMin: 2000000, budgetMax: 1000000 }, NOW));
    expect(e.budgetMax).toBe('Max budget must be ≥ min budget');
    expect(() => createLead({ name: 'A', budgetMin: 1000000, budgetMax: 1000000 }, NOW)).not.toThrow();
  });

  it('negative budget and bad bedrooms error', () => {
    expect(errorsOf(() => createLead({ name: 'A', budgetMin: -1 }, NOW)).budgetMin).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', minBedrooms: 2.5 }, NOW)).minBedrooms).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', minBedrooms: 21 }, NOW)).minBedrooms).toBeTruthy();
  });

  it('invalid phone / email errors', () => {
    expect(errorsOf(() => createLead({ name: 'A', phone: '71234567' }, NOW)).phone).toBe('Invalid phone number');
    expect(errorsOf(() => createLead({ name: 'A', email: 'nope' }, NOW)).email).toBeTruthy();
  });

  it('invalid enums error', () => {
    expect(errorsOf(() => createLead({ name: 'A', intent: 'Lease' }, NOW)).intent).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', temperature: 'Hotter' }, NOW)).temperature).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', propertyTypes: ['Castle'] }, NOW)).propertyTypes).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', source: 'Carrier pigeon' }, NOW)).source).toBeTruthy();
  });

  it('consent requires date and method', () => {
    const e = errorsOf(() => createLead({ name: 'A', consentGiven: true }, NOW));
    expect(e.consentDate).toBeTruthy();
    expect(e.consentMethod).toBeTruthy();
    expect(errorsOf(() => createLead({ name: 'A', consentGiven: true, consentDate: '2026-12-01' }, NOW)).consentMethod).toBeTruthy();
    const ok = createLead({ name: 'A', consentGiven: true, consentDate: '2026-12-01', consentMethod: 'WhatsApp' }, NOW);
    expect(ok.consentGiven).toBe(true);
    expect(errorsOf(() => createLead({ name: 'A', consentGiven: true, consentDate: '01/12/2026', consentMethod: 'Verbal' }, NOW)).consentDate).toBeTruthy();
  });

  it('propertyTypes accepts an array', () => {
    expect(createLead({ name: 'A', propertyTypes: ['Condo', 'HDB'] }, NOW).propertyTypes).toEqual(['Condo', 'HDB']);
  });

  it('validateLead returns {ok, errors}', () => {
    const l = createLead({ name: 'A' }, NOW);
    expect(validateLead(l)).toEqual({ ok: true, errors: {} });
    expect(validateLead({ ...l, name: null }).ok).toBe(false);
  });
});

describe('updateLeadFields', () => {
  it('ignores id/createdAt/stage/stageHistory/lostReason and re-derives norms', () => {
    const l = createLead({ name: 'A', phone: '91234567' }, NOW);
    const later = new Date(NOW.getTime() + 60000);
    const u = updateLeadFields(l, { id: 'x', createdAt: 'x', stage: 'Won', stageHistory: [], lostReason: 'x', phone: '+65 8123 4567', name: 'B' }, later);
    expect(u.id).toBe(l.id);
    expect(u.createdAt).toBe(l.createdAt);
    expect(u.stage).toBe('New');
    expect(u.stageHistory).toEqual(l.stageHistory);
    expect(u.lostReason).toBeNull();
    expect(u.phoneNorm).toBe('+6581234567');
    expect(u.name).toBe('B');
    expect(u.updatedAt).toBe(later.toISOString());
    expect(l.name).toBe('A'); // not mutated
  });

  it('validates', () => {
    const l = createLead({ name: 'A' }, NOW);
    expect(() => updateLeadFields(l, { name: '' }, NOW)).toThrow(ValidationError);
  });
});

describe('createListing', () => {
  const base = { address: '123 Tampines St 11', listingType: 'Sale', price: 'S$1,200,000', bedrooms: '3' };

  it("coerces price 'S$1,200,000' and initialises statusHistory", () => {
    const l = createListing(base, NOW);
    expect(l.price).toBe(1200000);
    expect(l.bedrooms).toBe(3);
    expect(l.status).toBe('Available');
    expect(l.statusHistory).toEqual([{ status: 'Available', at: NOW.toISOString() }]);
    expect(l.photos).toEqual([]);
    expect(l.lastActivityAt).toBe(l.createdAt);
    expect(l.unit).toBeNull();
  });

  it('honours input status', () => {
    const l = createListing({ ...base, status: 'Under offer' }, NOW);
    expect(l.statusHistory).toEqual([{ status: 'Under offer', at: NOW.toISOString() }]);
  });

  it('derives ownerPhoneNorm', () => {
    expect(createListing({ ...base, ownerPhone: '9123 4567' }, NOW).ownerPhoneNorm).toBe('+6591234567');
  });

  it('Sold on a Rent listing errors; Rented on Sale errors', () => {
    expect(errorsOf(() => createListing({ ...base, listingType: 'Rent', price: 3000, status: 'Sold' }, NOW)).status).toBeTruthy();
    expect(errorsOf(() => createListing({ ...base, status: 'Rented' }, NOW)).status).toBeTruthy();
    expect(() => createListing({ ...base, status: 'Sold' }, NOW)).not.toThrow();
    expect(() => createListing({ ...base, listingType: 'Rent', price: 3000, status: 'Rented' }, NOW)).not.toThrow();
  });

  it('bedrooms 0 is allowed; 21 and 2.5 are not', () => {
    expect(createListing({ ...base, bedrooms: 0 }, NOW).bedrooms).toBe(0);
    expect(errorsOf(() => createListing({ ...base, bedrooms: 21 }, NOW)).bedrooms).toBeTruthy();
    expect(errorsOf(() => createListing({ ...base, bedrooms: 2.5 }, NOW)).bedrooms).toBeTruthy();
  });

  it('required and invalid fields', () => {
    const e = errorsOf(() => createListing({}, NOW));
    expect(Object.keys(e)).toEqual(expect.arrayContaining(['address', 'listingType', 'price', 'bedrooms']));
    expect(errorsOf(() => createListing({ ...base, price: 0 }, NOW)).price).toBeTruthy();
    expect(errorsOf(() => createListing({ ...base, price: 'abc' }, NOW)).price).toBeTruthy();
    expect(errorsOf(() => createListing({ ...base, postalCode: '12345' }, NOW)).postalCode).toBeTruthy();
    expect(createListing({ ...base, postalCode: '520123' }, NOW).postalCode).toBe('520123');
    expect(errorsOf(() => createListing({ ...base, propertyType: 'Castle' }, NOW)).propertyType).toBeTruthy();
    expect(errorsOf(() => createListing({ ...base, sizeSqft: -1 }, NOW)).sizeSqft).toBeTruthy();
  });

  it('validateListing max 8 photos', () => {
    const l = createListing(base, NOW);
    expect(validateListing({ ...l, photos: new Array(9).fill({}) }).errors.photos).toBeTruthy();
    expect(validateListing({ ...l, photos: new Array(8).fill({}) }).ok).toBe(true);
  });

  it('updateListingFields ignores status/statusHistory/photos', () => {
    const l = createListing(base, NOW);
    const u = updateListingFields(l, { status: 'Sold', statusHistory: [], photos: [{ id: 'p' }], price: '1.1m', id: 'x' }, NOW);
    expect(u.status).toBe('Available');
    expect(u.statusHistory).toEqual(l.statusHistory);
    expect(u.photos).toEqual([]);
    expect(u.price).toBe(1100000);
    expect(u.id).toBe(l.id);
  });

  it('updateListingFields: changing a Sold listing to Rent fails validation', () => {
    const l = createListing({ ...base, status: 'Sold' }, NOW);
    expect(() => updateListingFields(l, { listingType: 'Rent' }, NOW)).toThrow(ValidationError);
  });
});

describe('createViewing', () => {
  it('derives endAt with default 30 minutes', () => {
    const v = createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z' }, NOW);
    expect(v.durationMin).toBe(30);
    expect(v.endAt).toBe('2026-12-14T07:30:00.000Z');
    expect(v.outcome).toBe('Scheduled');
  });
  it('uses settings.defaultViewingMinutes and explicit duration', () => {
    expect(createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z' }, NOW, { defaultViewingMinutes: 45 }).endAt)
      .toBe('2026-12-14T07:45:00.000Z');
    expect(createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z', durationMin: 60 }, NOW).endAt)
      .toBe('2026-12-14T08:00:00.000Z');
  });
  it('validates', () => {
    const e = errorsOf(() => createViewing({}, NOW));
    expect(Object.keys(e)).toEqual(expect.arrayContaining(['leadId', 'listingId', 'startAt']));
    expect(errorsOf(() => createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z', durationMin: 4 }, NOW)).durationMin).toBeTruthy();
    expect(errorsOf(() => createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z', durationMin: 481 }, NOW)).durationMin).toBeTruthy();
    expect(validateViewing(createViewing({ leadId: 'l', listingId: 's', startAt: '2026-12-14T07:00:00.000Z' }, NOW)).ok).toBe(true);
  });
});

describe('createFollowup / createTemplate', () => {
  it('follow-up defaults and link requirement', () => {
    const f = createFollowup({ title: 'Call back', dueAt: '2026-12-11T01:00:00.000Z', leadId: 'l' }, NOW);
    expect(f.status).toBe('open');
    expect(f.source).toBe('manual');
    expect(f.listingId).toBeNull();
    expect(errorsOf(() => createFollowup({ title: 'x', dueAt: '2026-12-11T01:00:00.000Z' }, NOW)).leadId).toBeTruthy();
    expect(errorsOf(() => createFollowup({ leadId: 'l' }, NOW))).toMatchObject({ title: expect.any(String), dueAt: expect.any(String) });
  });
  it('template', () => {
    const t = createTemplate({ name: 'Hi', body: 'Hello {{lead.name}}' }, NOW);
    expect(t.isDefault).toBe(false);
    expect(errorsOf(() => createTemplate({ name: '', body: '' }, NOW))).toMatchObject({ name: expect.any(String), body: expect.any(String) });
  });
});

describe('diffFields', () => {
  it('handles scalars, arrays and undefined/null equivalence', () => {
    const before = { a: 1, b: ['Condo'], c: null, d: 'x' };
    const after = { a: 2, b: ['Condo', 'HDB'], c: undefined, d: 'x' };
    expect(diffFields(before, after, ['a', 'b', 'c', 'd'])).toEqual([
      { field: 'a', from: 1, to: 2 },
      { field: 'b', from: ['Condo'], to: ['Condo', 'HDB'] },
    ]);
    expect(diffFields({ b: ['A', 'B'] }, { b: ['A', 'B'] }, ['b'])).toEqual([]);
    expect(diffFields({ b: ['A', 'B'] }, { b: ['B', 'A'] }, ['b'])).toHaveLength(1);
  });
});

describe('lead remarks (latest status)', () => {
  const later = new Date(NOW.getTime() + 3600_000);
  it('stamps remarksUpdatedAt on create only when there are remarks', () => {
    expect(createLead({ name: 'A', remarks: 'Called, no answer' }, NOW).remarksUpdatedAt).toBe(NOW.toISOString());
    expect(createLead({ name: 'A' }, NOW).remarksUpdatedAt).toBeNull();
  });
  it('updates remarksUpdatedAt only when remarks change', () => {
    const l = createLead({ name: 'A', remarks: 'Called, no answer' }, NOW);
    const same = updateLeadFields(l, { remarks: '  Called, no answer ', temperature: 'Hot' }, later);
    expect(same.remarksUpdatedAt).toBe(NOW.toISOString());
    const changed = updateLeadFields(l, { remarks: 'WhatsApped 14 Dec' }, later);
    expect(changed.remarks).toBe('WhatsApped 14 Dec');
    expect(changed.remarksUpdatedAt).toBe(later.toISOString());
    expect(updateLeadFields(changed, { remarks: '' }, later).remarksUpdatedAt).toBeNull();
  });
  it('handles leads saved before remarksUpdatedAt existed', () => {
    const { remarksUpdatedAt, ...old } = createLead({ name: 'A', remarks: 'old note' }, NOW);
    expect(updateLeadFields(old, { name: 'B' }, later).remarksUpdatedAt).toBeNull();
    expect(updateLeadFields(old, { remarks: 'new' }, later).remarksUpdatedAt).toBe(later.toISOString());
  });
});
