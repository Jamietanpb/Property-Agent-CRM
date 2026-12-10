// PIN hashing and lock helpers (§3.13, §5.14). Pure; uses globalThis.crypto (browser + Node 22).
import { ValidationError } from './models.js';

const DEFAULT_ITERATIONS = 1000;
const LOCKOUT_FAILS = 5;
const LOCKOUT_MS = 30000;

const toHex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

export function isValidPin(pin) {
  return (typeof pin === 'string' || typeof pin === 'number') && /^\d{4,8}$/.test(String(pin));
}

export function generateSalt() {
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

/** h0 = SHA-256(utf8(salt + ':' + pin)); h(i+1) = SHA-256(h(i)) for iterations-1 rounds; lowercase hex. */
export async function hashPin(pin, saltHex, iterations = DEFAULT_ITERATIONS) {
  const subtle = globalThis.crypto.subtle;
  const n = Math.max(1, Math.floor(Number(iterations) || DEFAULT_ITERATIONS));
  let h = await subtle.digest('SHA-256', new TextEncoder().encode(`${saltHex}:${pin}`));
  for (let i = 1; i < n; i++) h = await subtle.digest('SHA-256', h);
  return toHex(h);
}

function constantTimeEqual(a, b) {
  const x = String(a);
  const y = String(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export async function verifyPin(pin, { pinHash, pinSalt, pinIterations } = {}) {
  if (!pinHash || !pinSalt || !isValidPin(pin)) return false;
  const h = await hashPin(String(pin), pinSalt, pinIterations ?? DEFAULT_ITERATIONS);
  return constantTimeEqual(h, String(pinHash).toLowerCase());
}

export async function createPinRecord(pin) {
  if (!isValidPin(pin)) throw new ValidationError({ pin: 'PIN must be 4–8 digits' });
  const pinSalt = generateSalt();
  const pinIterations = DEFAULT_ITERATIONS;
  const pinHash = await hashPin(String(pin), pinSalt, pinIterations);
  return { pinHash, pinSalt, pinIterations };
}

/** true when idle for >= autoLockMinutes; falsy/<=0 minutes never locks. */
export function shouldAutoLock(lastActiveMs, nowMs, autoLockMinutes) {
  const m = Number(autoLockMinutes);
  if (!Number.isFinite(m) || m <= 0) return false;
  return nowMs - lastActiveMs >= m * 60 * 1000;
}

/** >= 5 consecutive fails -> 30000 - elapsed since last fail (min 0); else 0. */
export function lockoutRemainingMs(failedCount, lastFailMs, nowMs) {
  if (!(failedCount >= LOCKOUT_FAILS)) return 0;
  return Math.max(0, LOCKOUT_MS - (nowMs - lastFailMs));
}
