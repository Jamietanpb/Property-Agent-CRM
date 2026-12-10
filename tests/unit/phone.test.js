import { describe, it, expect } from 'vitest';
import { normalizePhone, isSgNumber, formatPhone, telLink, waLink } from '../../app/js/core/phone.js';

describe('normalizePhone', () => {
  it.each(['9123 4567', '+65 9123-4567', '6591234567', '(65) 9123 4567', '006591234567', '91234567', ' +6591234567 '])(
    '%s -> +6591234567', (raw) => {
      expect(normalizePhone(raw)).toBe('+6591234567');
    });

  it('accepts SG numbers starting 3, 6, 8, 9', () => {
    expect(normalizePhone('61234567')).toBe('+6561234567');
    expect(normalizePhone('81234567')).toBe('+6581234567');
    expect(normalizePhone('31234567')).toBe('+6531234567');
  });

  it('rejects SG-length numbers with other first digits', () => {
    expect(normalizePhone('71234567')).toBeNull();
    expect(normalizePhone('11234567')).toBeNull();
    expect(normalizePhone('6571234567')).toBeNull(); // 10 digits, 65 prefix but bad digit 3, no plus
  });

  it('foreign numbers need a + or 00 prefix and 8–15 digits', () => {
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123');
    expect(normalizePhone('0044 7700 900123')).toBe('+447700900123');
    expect(normalizePhone('447700900123')).toBeNull();
    expect(normalizePhone('+1234567')).toBeNull(); // 7 digits
    expect(normalizePhone('+1234567890123456')).toBeNull(); // 16 digits
  });

  it('empty and garbage -> null', () => {
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('   ')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
    expect(normalizePhone('9123')).toBeNull();
  });
});

describe('phone helpers', () => {
  it('isSgNumber', () => {
    expect(isSgNumber('+6591234567')).toBe(true);
    expect(isSgNumber('+447700900123')).toBe(false);
    expect(isSgNumber('91234567')).toBe(false);
    expect(isSgNumber(null)).toBe(false);
  });

  it('formatPhone', () => {
    expect(formatPhone('91234567')).toBe('+65 9123 4567');
    expect(formatPhone('+44 7700 900123')).toBe('+447700900123');
    expect(formatPhone('not a phone')).toBe('not a phone');
  });

  it('telLink', () => {
    expect(telLink('9123 4567')).toBe('tel:+6591234567');
    expect(telLink('+44 7700 900123')).toBe('tel:+447700900123');
    expect(telLink('abc')).toBeNull();
  });

  it('waLink without and with text (spaces, &, emoji)', () => {
    expect(waLink('9123 4567')).toBe('https://wa.me/6591234567');
    expect(waLink('91234567', '')).toBe('https://wa.me/6591234567');
    const text = 'Hi Tan & family 👋 see you?';
    const link = waLink('91234567', text);
    expect(link).toBe('https://wa.me/6591234567?text=Hi%20Tan%20%26%20family%20%F0%9F%91%8B%20see%20you%3F');
    expect(decodeURIComponent(link.split('?text=')[1])).toBe(text);
    expect(waLink('+44 7700 900123', 'x')).toBe('https://wa.me/447700900123?text=x');
    expect(waLink('71234567', 'x')).toBeNull();
  });
});
