import { describe, it, expect } from 'vitest';
import { filterListings, sortListings, filterLeads, sortLeads } from '../../app/js/core/query.js';
import { NOW, DAY } from './helpers.js';

const iso = (daysAgo) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
const listings = [
  { id: 'a', address: '123 Tampines St 11', unit: '#08-123', postalCode: '521123', ownerName: 'Mr Lim', description: 'Near MRT', status: 'Available', listingType: 'Sale', propertyType: 'HDB', bedrooms: 3, price: 550000, createdAt: iso(30), updatedAt: iso(2), lastActivityAt: iso(20) },
  { id: 'b', address: '8 Orchard Blvd', postalCode: '248646', ownerName: 'Ms Tan', status: 'Under offer', listingType: 'Sale', propertyType: 'Condo', bedrooms: 2, price: 2100000, createdAt: iso(10), updatedAt: iso(1), lastActivityAt: iso(1) },
  { id: 'c', address: '5 Holland Rd', status: 'Rented', listingType: 'Rent', propertyType: 'Landed', bedrooms: 5, price: 12000, createdAt: iso(60), updatedAt: iso(5), lastActivityAt: iso(50) },
  { id: 'd', address: '9 Bedok North', status: 'Available', listingType: 'Rent', propertyType: 'HDB', bedrooms: 4, price: 3500, createdAt: iso(5), updatedAt: iso(3), lastActivityAt: null },
];
const ids = (xs) => xs.map((x) => x.id);

describe('filterListings', () => {
  it('q search on address, postal, unit, owner, description (case-insensitive)', () => {
    expect(ids(filterListings(listings, { q: 'tampines' }))).toEqual(['a']);
    expect(ids(filterListings(listings, { q: '248646' }))).toEqual(['b']);
    expect(ids(filterListings(listings, { q: '#08' }))).toEqual(['a']);
    expect(ids(filterListings(listings, { q: 'ms tan' }))).toEqual(['b']);
    expect(ids(filterListings(listings, { q: 'mrt' }))).toEqual(['a']);
    expect(ids(filterListings(listings, { q: '  ' }))).toEqual(['a', 'b', 'c', 'd']);
  });

  it("status 'active' and a specific value", () => {
    expect(ids(filterListings(listings, { status: 'active' }))).toEqual(['a', 'b', 'd']);
    expect(ids(filterListings(listings, { status: 'Rented' }))).toEqual(['c']);
  });

  it('type, propertyType, minBeds', () => {
    expect(ids(filterListings(listings, { listingType: 'Rent' }))).toEqual(['c', 'd']);
    expect(ids(filterListings(listings, { propertyType: 'HDB' }))).toEqual(['a', 'd']);
    expect(ids(filterListings(listings, { minBeds: 4 }))).toEqual(['c', 'd']);
  });

  it('price range inclusive', () => {
    expect(ids(filterListings(listings, { minPrice: 3500, maxPrice: 550000 }))).toEqual(['a', 'c', 'd']);
    expect(ids(filterListings(listings, { minPrice: 1000000 }))).toEqual(['b']);
  });

  it('stale filter', () => {
    expect(ids(filterListings(listings, { stale: true, now: NOW }))).toEqual(['a']);
    expect(ids(filterListings(listings, { stale: true, now: NOW, staleDays: 30 }))).toEqual([]);
  });

  it('does not mutate input', () => {
    const before = JSON.stringify(listings);
    filterListings(listings, { q: 'x', status: 'active' });
    sortListings(listings, 'price-asc');
    expect(JSON.stringify(listings)).toBe(before);
  });
});

describe('sortListings', () => {
  it('each sort', () => {
    expect(ids(sortListings(listings))).toEqual(['b', 'a', 'd', 'c']); // updated desc
    expect(ids(sortListings(listings, 'updated'))).toEqual(['b', 'a', 'd', 'c']);
    expect(ids(sortListings(listings, 'price-asc'))).toEqual(['d', 'c', 'a', 'b']);
    expect(ids(sortListings(listings, 'price-desc'))).toEqual(['b', 'a', 'c', 'd']);
    expect(ids(sortListings(listings, 'bedrooms'))[0]).toBe('c');
    expect(ids(sortListings(listings, 'activity'))).toEqual(['c', 'a', 'd', 'b']); // lastActivityAt ?? createdAt asc
    expect(ids(sortListings(listings, 'created'))).toEqual(['d', 'b', 'a', 'c']);
  });
});

const leads = [
  { id: 'l1', name: 'Alice Tan', phone: '9123 4567', phoneNorm: '+6591234567', email: 'alice@example.com', remarks: 'wants high floor', stage: 'New', intent: 'Buy', temperature: 'Warm', source: 'Referral', consentGiven: true, budgetMax: 1000000, createdAt: iso(10), updatedAt: iso(3) },
  { id: 'l2', name: 'bob Lee', phone: '+65 8123-0000', phoneNorm: '+6581230000', email: null, remarks: null, stage: 'Won', intent: 'Rent', temperature: 'Hot', source: 'PropertyGuru', consentGiven: false, budgetMin: 3000, createdAt: iso(20), updatedAt: iso(1) },
  { id: 'l3', name: 'Charlie', phone: null, phoneNorm: null, email: 'c@x.com', remarks: null, stage: 'Lost', intent: 'Buy', temperature: 'Cold', source: null, consentGiven: false, budgetMax: 2000000, createdAt: iso(5), updatedAt: iso(2) },
  { id: 'l4', name: 'Dana', phone: null, phoneNorm: null, email: null, stage: 'Viewing', intent: 'Buy', temperature: 'Hot', consentGiven: true, createdAt: iso(1), updatedAt: iso(4) },
];

describe('filterLeads', () => {
  it("q matches phone digits '9123' and email", () => {
    expect(ids(filterLeads(leads, { q: '9123' }))).toEqual(['l1']);
    expect(ids(filterLeads(leads, { q: '+65 9123 4567' }))).toEqual(['l1']);
    expect(ids(filterLeads(leads, { q: '81230000' }))).toEqual(['l2']);
    expect(ids(filterLeads(leads, { q: 'ALICE@' }))).toEqual(['l1']);
    expect(ids(filterLeads(leads, { q: 'bob' }))).toEqual(['l2']);
    expect(ids(filterLeads(leads, { q: 'high floor' }))).toEqual(['l1']);
  });

  it('noConsent, stage, intent, temperature, source, active', () => {
    expect(ids(filterLeads(leads, { noConsent: true }))).toEqual(['l2', 'l3']);
    expect(ids(filterLeads(leads, { stage: 'Won' }))).toEqual(['l2']);
    expect(ids(filterLeads(leads, { intent: 'Rent' }))).toEqual(['l2']);
    expect(ids(filterLeads(leads, { temperature: 'Hot' }))).toEqual(['l2', 'l4']);
    expect(ids(filterLeads(leads, { source: 'Referral' }))).toEqual(['l1']);
    expect(ids(filterLeads(leads, { active: true }))).toEqual(['l1', 'l4']);
  });
});

describe('sortLeads', () => {
  it('temperature then updated desc', () => {
    expect(ids(sortLeads(leads, 'temperature'))).toEqual(['l2', 'l4', 'l1', 'l3']);
  });
  it('other sorts', () => {
    expect(ids(sortLeads(leads))).toEqual(['l2', 'l3', 'l1', 'l4']);
    expect(ids(sortLeads(leads, 'name'))).toEqual(['l1', 'l2', 'l3', 'l4']); // case-insensitive
    expect(ids(sortLeads(leads, 'budget-desc')).slice(0, 3)).toEqual(['l3', 'l1', 'l2']);
    expect(ids(sortLeads(leads, 'created'))).toEqual(['l4', 'l3', 'l1', 'l2']);
  });
});
