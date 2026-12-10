import { describe, it, expect } from 'vitest';
import { normalizeEmail, findDuplicateLeads, dedupeRows } from '../../app/js/core/duplicates.js';

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Alice.Tan@Example.COM ')).toBe('alice.tan@example.com');
  });
  it('invalid -> null', () => {
    expect(normalizeEmail('alice@')).toBeNull();
    expect(normalizeEmail('alice@example')).toBeNull();
    expect(normalizeEmail('a b@example.com')).toBeNull();
    expect(normalizeEmail('')).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });
});

describe('findDuplicateLeads', () => {
  const leads = [
    { id: 'a', name: 'Alice', phone: '9123 4567', phoneNorm: '+6591234567', email: 'alice@x.com', emailNorm: 'alice@x.com' },
    { id: 'b', name: 'Bob', phone: null, phoneNorm: null, email: null, emailNorm: null },
    { id: 'c', name: 'Carol', phone: '+44 7700 900123', phoneNorm: '+447700900123', email: null, emailNorm: null },
  ];

  it('email case and whitespace', () => {
    const r = findDuplicateLeads({ email: '  ALICE@X.com ' }, leads);
    expect(r.map((d) => d.lead.id)).toEqual(['a']);
    expect(r[0].matchedOn).toEqual(['email']);
  });

  it('phone match across formats', () => {
    for (const phone of ['+65 9123-4567', '6591234567', '91234567']) {
      const r = findDuplicateLeads({ phone }, leads);
      expect(r.map((d) => d.lead.id)).toEqual(['a']);
      expect(r[0].matchedOn).toEqual(['phone']);
    }
    expect(findDuplicateLeads({ phone: '0044 7700 900123' }, leads).map((d) => d.lead.id)).toEqual(['c']);
  });

  it('uses precomputed norms when present', () => {
    const r = findDuplicateLeads({ phoneNorm: '+6591234567' }, leads);
    expect(r).toHaveLength(1);
  });

  it('excludes self by id', () => {
    expect(findDuplicateLeads({ id: 'a', phone: '91234567', email: 'alice@x.com' }, leads)).toEqual([]);
  });

  it('matchedOn lists both', () => {
    const r = findDuplicateLeads({ phone: '91234567', email: 'Alice@X.com' }, leads);
    expect(r).toHaveLength(1);
    expect(r[0].matchedOn).toEqual(['phone', 'email']);
  });

  it('name is never used', () => {
    expect(findDuplicateLeads({ name: 'Alice', phone: '81111111' }, leads)).toEqual([]);
  });

  it('no false positive on null values', () => {
    expect(findDuplicateLeads({ phone: null, email: null }, leads)).toEqual([]);
    expect(findDuplicateLeads({ phone: 'abc', email: 'nope' }, leads)).toEqual([]); // invalid -> null norms
    expect(findDuplicateLeads({ email: 'z@z.com' }, leads)).toEqual([]);
  });
});

describe('dedupeRows', () => {
  it('catches an in-file duplicate and an existing duplicate', () => {
    const existing = [{ id: 'e1', name: 'Existing', phoneNorm: '+6591234567', emailNorm: null }];
    const rows = [
      { name: 'Dup of existing', phone: '+65 9123 4567' }, // 0
      { name: 'New A', phone: '81234567', email: 'a@x.com' }, // 1
      { name: 'Dup of A by email', phone: null, email: 'A@X.COM' }, // 2
      { name: 'Unique', phone: '98765432' }, // 3
      { name: 'Dup of A by phone', phone: '+65 8123 4567' }, // 4
      { name: 'No contact', phone: null, email: null }, // 5
      { name: 'No contact 2' }, // 6
    ];
    const { unique, duplicates } = dedupeRows(rows, existing);
    expect(unique.map((r) => r.name)).toEqual(['New A', 'Unique', 'No contact', 'No contact 2']);
    expect(duplicates.map((d) => d.index)).toEqual([0, 2, 4]);
    expect(duplicates[0].duplicateOf.id).toBe('e1');
    expect(duplicates[0].matchedOn).toEqual(['phone']);
    expect(duplicates[1].duplicateOf.name).toBe('New A');
    expect(duplicates[1].matchedOn).toEqual(['email']);
    expect(duplicates[2].duplicateOf.name).toBe('New A');
    expect(duplicates[2].candidate).toBe(rows[4]);
  });

  it('empty input', () => {
    expect(dedupeRows([], [])).toEqual({ unique: [], duplicates: [] });
  });
});
