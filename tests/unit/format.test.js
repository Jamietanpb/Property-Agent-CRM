import { describe, it, expect } from 'vitest';
import { formatSGD, formatPrice, formatBudget, formatBedrooms, formatSqft, parseMoney } from '../../app/js/core/format.js';

describe('format', () => {
  it('formatSGD grouping, rounding and null', () => {
    expect(formatSGD(1250000)).toBe('S$1,250,000');
    expect(formatSGD(999)).toBe('S$999');
    expect(formatSGD(1000)).toBe('S$1,000');
    expect(formatSGD(0)).toBe('S$0');
    expect(formatSGD(3499.6)).toBe('S$3,500');
    expect(formatSGD(null)).toBe('—');
    expect(formatSGD(undefined)).toBe('—');
    expect(formatSGD(NaN)).toBe('—');
  });

  it('formatPrice for Sale and Rent', () => {
    expect(formatPrice({ listingType: 'Sale', price: 1250000 })).toBe('S$1,250,000');
    expect(formatPrice({ listingType: 'Rent', price: 3500 })).toBe('S$3,500/mo');
  });

  it('formatBudget in all 4 forms plus Rent /mo', () => {
    expect(formatBudget({ intent: 'Buy', budgetMin: 800000, budgetMax: 1000000 })).toBe('S$800,000 – S$1,000,000');
    expect(formatBudget({ intent: 'Buy', budgetMin: null, budgetMax: 1000000 })).toBe('Up to S$1,000,000');
    expect(formatBudget({ intent: 'Buy', budgetMin: 800000, budgetMax: null })).toBe('From S$800,000');
    expect(formatBudget({ intent: 'Buy', budgetMin: null, budgetMax: null })).toBe('No budget');
    expect(formatBudget({ intent: 'Rent', budgetMin: 3000, budgetMax: 4000 })).toBe('S$3,000/mo – S$4,000/mo');
    expect(formatBudget({ intent: 'Rent', budgetMax: 4000 })).toBe('Up to S$4,000/mo');
    expect(formatBudget({ intent: 'Rent', budgetMin: 3000 })).toBe('From S$3,000/mo');
    expect(formatBudget({ intent: 'Rent' })).toBe('No budget');
  });

  it('formatBedrooms and formatSqft', () => {
    expect(formatBedrooms(0)).toBe('Studio');
    expect(formatBedrooms(1)).toBe('1 bed');
    expect(formatBedrooms(3)).toBe('3 beds');
    expect(formatSqft(1200)).toBe('1,200 sqft');
    expect(formatSqft(850)).toBe('850 sqft');
  });

  it('parseMoney', () => {
    expect(parseMoney('S$1,200,000')).toBe(1200000);
    expect(parseMoney('$1,200,000')).toBe(1200000);
    expect(parseMoney(' 1 200 000 ')).toBe(1200000);
    expect(parseMoney('1.2m')).toBe(1200000);
    expect(parseMoney('1.2M')).toBe(1200000);
    expect(parseMoney('1.15m')).toBe(1150000);
    expect(parseMoney('3.5k')).toBe(3500);
    expect(parseMoney('S$3.5K')).toBe(3500);
    expect(parseMoney('3500')).toBe(3500);
    expect(parseMoney(3500)).toBe(3500);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney('1.2.3')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
  });
});
