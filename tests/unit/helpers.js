// Shared test helpers (not a test file).
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from '../../app/js/core/db.js';
import { uid } from '../../app/js/core/models.js';

/** Local (Asia/Singapore) wall-clock -> Date. Month is 1-based. */
export const sg = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);

export const NOW = sg(2026, 12, 10, 12, 0); // Thu 10 Dec 2026, 12:00 pm SGT
export const DAY = 24 * 60 * 60 * 1000;

export async function freshDB() {
  return openDB({ name: 'test-' + uid(), indexedDB: new IDBFactory() });
}

let n = 0;
export function mkLead(over = {}) {
  n++;
  return {
    id: 'lead-' + n,
    name: 'Lead ' + n,
    intent: 'Buy',
    budgetMin: null,
    budgetMax: null,
    minBedrooms: null,
    propertyTypes: [],
    temperature: 'Warm',
    stage: 'New',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

export function mkListing(over = {}) {
  n++;
  return {
    id: 'listing-' + n,
    address: n + ' Test Road',
    listingType: 'Sale',
    price: 1000000,
    bedrooms: 3,
    propertyType: 'Condo',
    status: 'Available',
    ...over,
  };
}
