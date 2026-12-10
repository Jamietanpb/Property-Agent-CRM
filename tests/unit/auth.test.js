import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { isValidPin, generateSalt, hashPin, verifyPin, createPinRecord, shouldAutoLock, lockoutRemainingMs } from '../../app/js/core/auth.js';
import { ValidationError } from '../../app/js/core/models.js';

// Independent reference implementation of §3.13
function refHash(pin, salt, iterations) {
  let h = createHash('sha256').update(Buffer.from(`${salt}:${pin}`, 'utf8')).digest();
  for (let i = 1; i < iterations; i++) h = createHash('sha256').update(h).digest();
  return h.toString('hex');
}

const SALT = '00112233445566778899aabbccddeeff';

describe('auth', () => {
  it('isValidPin', () => {
    for (const p of ['1234', '12345678', '0000']) expect(isValidPin(p)).toBe(true);
    for (const p of ['123', '123456789', '12a4', '', ' 1234', '12.4', null, undefined]) expect(isValidPin(p)).toBe(false);
  });

  it('generateSalt is 32 hex chars and random', () => {
    const s = generateSalt();
    expect(s).toMatch(/^[0-9a-f]{32}$/);
    expect(generateSalt()).not.toBe(s);
  });

  it('hashPin matches the spec algorithm, 64 lowercase hex', async () => {
    const h = await hashPin('1234', SALT, 1000);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(refHash('1234', SALT, 1000));
    expect(await hashPin('1234', SALT, 1)).toBe(refHash('1234', SALT, 1));
    expect(await hashPin('1234', SALT)).toBe(h); // default 1000
  });

  it('hashPin deterministic for same salt, different for different salt/pin/iterations', async () => {
    const a = await hashPin('1234', SALT);
    expect(await hashPin('1234', SALT)).toBe(a);
    expect(await hashPin('1234', 'ffeeddccbbaa99887766554433221100')).not.toBe(a);
    expect(await hashPin('1235', SALT)).not.toBe(a);
    expect(await hashPin('1234', SALT, 999)).not.toBe(a);
  });

  it('verifyPin true/false', async () => {
    const rec = await createPinRecord('482916');
    expect(rec.pinSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(rec.pinIterations).toBe(1000);
    expect(rec.pinHash).toBe(refHash('482916', rec.pinSalt, 1000));
    expect(await verifyPin('482916', rec)).toBe(true);
    expect(await verifyPin('482917', rec)).toBe(false);
    expect(await verifyPin('', rec)).toBe(false);
    expect(await verifyPin('482916', { pinHash: null, pinSalt: null })).toBe(false);
    expect(await verifyPin('482916', { ...rec, pinHash: rec.pinHash.toUpperCase() })).toBe(true);
  });

  it('createPinRecord rejects invalid PINs', async () => {
    await expect(createPinRecord('12')).rejects.toBeInstanceOf(ValidationError);
    await expect(createPinRecord('abcd')).rejects.toBeInstanceOf(ValidationError);
  });

  it('shouldAutoLock boundary', () => {
    const t0 = 1_000_000;
    expect(shouldAutoLock(t0, t0 + 5 * 60000 - 1, 5)).toBe(false);
    expect(shouldAutoLock(t0, t0 + 5 * 60000, 5)).toBe(true);
    expect(shouldAutoLock(t0, t0 + 60000, 1)).toBe(true);
    expect(shouldAutoLock(t0, t0 + 10 * 60000, 15)).toBe(false);
  });

  it('lockoutRemainingMs', () => {
    const t = 5_000_000;
    expect(lockoutRemainingMs(4, t, t)).toBe(0);
    expect(lockoutRemainingMs(5, t, t)).toBe(30000);
    expect(lockoutRemainingMs(5, t, t + 10000)).toBe(20000);
    expect(lockoutRemainingMs(7, t, t + 29999)).toBe(1);
    expect(lockoutRemainingMs(5, t, t + 30000)).toBe(0);
    expect(lockoutRemainingMs(5, t, t + 60000)).toBe(0);
  });
});
