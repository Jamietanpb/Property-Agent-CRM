// SG-first phone normalisation (§3.9). Pure.

const SG_FIRST = ['3', '6', '8', '9'];

/** -> E.164 string or null */
export function normalizePhone(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const hasPlus = s.startsWith('+') || s.startsWith('00');
  let digits = s.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 8 && SG_FIRST.includes(digits[0])) return '+65' + digits;
  if (digits.length === 10 && digits.startsWith('65') && SG_FIRST.includes(digits[2])) return '+' + digits;
  if (hasPlus && digits.length >= 8 && digits.length <= 15) return '+' + digits;
  return null;
}

export function isSgNumber(e164) {
  return typeof e164 === 'string' && /^\+65\d{8}$/.test(e164);
}

/** '+65 9123 4567' for SG, '+447700900123' for others, raw if invalid */
export function formatPhone(raw) {
  const n = normalizePhone(raw);
  if (!n) return raw == null ? '' : String(raw);
  if (isSgNumber(n)) return `+65 ${n.slice(3, 7)} ${n.slice(7)}`;
  return n;
}

export function telLink(raw) {
  const n = normalizePhone(raw);
  return n ? `tel:${n}` : null;
}

export function waLink(raw, text) {
  const n = normalizePhone(raw);
  if (!n) return null;
  const base = `https://wa.me/${n.slice(1)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
