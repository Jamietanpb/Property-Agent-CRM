// Pure money / size / bedroom formatting. Manual grouping, no Intl.

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

function groupInt(n) {
  const s = String(Math.abs(Math.round(n)));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

/** 1250000 -> 'S$1,250,000'; null/invalid -> '—' */
export function formatSGD(n) {
  if (!isNum(n)) return '—';
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}S$${groupInt(r)}`;
}

/** Sale -> 'S$1,250,000'; Rent -> 'S$3,500/mo' */
export function formatPrice(listing) {
  const price = listing?.price;
  if (!isNum(price)) return '—';
  return formatSGD(price) + (listing.listingType === 'Rent' ? '/mo' : '');
}

/** 'S$800,000 – S$1,000,000' | 'Up to S$1,000,000' | 'From S$800,000' | 'No budget' (+'/mo' per amount for Rent) */
export function formatBudget(lead) {
  const suffix = lead?.intent === 'Rent' ? '/mo' : '';
  const min = isNum(lead?.budgetMin) ? lead.budgetMin : null;
  const max = isNum(lead?.budgetMax) ? lead.budgetMax : null;
  const f = (n) => formatSGD(n) + suffix;
  if (min !== null && max !== null) return `${f(min)} – ${f(max)}`;
  if (max !== null) return `Up to ${f(max)}`;
  if (min !== null) return `From ${f(min)}`;
  return 'No budget';
}

/** 0 -> 'Studio', 1 -> '1 bed', 3 -> '3 beds'; null -> '—' */
export function formatBedrooms(n) {
  if (!isNum(n)) return '—';
  if (n === 0) return 'Studio';
  return n === 1 ? '1 bed' : `${n} beds`;
}

/** 1200 -> '1,200 sqft'; null -> '—' */
export function formatSqft(n) {
  if (!isNum(n)) return '—';
  return `${n < 0 ? '-' : ''}${groupInt(n)} sqft`;
}

/** 'S$1,200,000' -> 1200000, '1.2m' -> 1200000, '3.5k' -> 3500; invalid/empty -> null */
export function parseMoney(str) {
  if (str == null) return null;
  if (typeof str === 'number') return Number.isFinite(str) ? str : null;
  if (typeof str !== 'string') return null;
  const s = str.trim().replace(/s\$/gi, '').replace(/[$,\s]/g, '');
  const m = /^(\d+(?:\.\d+)?|\.\d+)([kKmM])?$/.exec(s);
  if (!m) return null;
  let v = Number(m[1]);
  if (m[2]) v *= m[2].toLowerCase() === 'k' ? 1e3 : 1e6;
  v = Math.round(v * 100) / 100; // kill float noise, e.g. 1.15m
  return Number.isFinite(v) ? v : null;
}
