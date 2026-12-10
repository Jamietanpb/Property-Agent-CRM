// Search / filter / sort for listings and leads (§5.11). Pure; never mutates inputs.
import { staleListings } from './followups.js';
import { isActiveLead } from './pipeline.js';

const TEMP_RANK = { Hot: 0, Warm: 1, Cold: 2 };

const blank = (v) => v == null || v === '' || v === 'all';
/** query-string friendly truthiness: true, 'true', '1', 'yes', 'on' */
const truthy = (v) => v === true || v === 1 || ['true', '1', 'yes', 'on'].includes(String(v).toLowerCase());
const numOrNull = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const includesCI = (hay, needle) => hay != null && String(hay).toLowerCase().includes(needle);
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const desc = (f) => (a, b) => cmpStr(String(f(b) ?? ''), String(f(a) ?? ''));
const asc = (f) => (a, b) => cmpStr(String(f(a) ?? ''), String(f(b) ?? ''));

export function filterListings(listings, { q, status, listingType, propertyType, minBeds, minPrice, maxPrice, stale, now = new Date(), staleDays = 14 } = {}) {
  let out = [...(listings || [])];
  const needle = q == null ? '' : String(q).trim().toLowerCase();
  if (needle) {
    out = out.filter((l) => ['address', 'unit', 'postalCode', 'ownerName', 'description'].some((f) => includesCI(l[f], needle)));
  }
  if (!blank(status)) {
    out = status === 'active'
      ? out.filter((l) => l.status === 'Available' || l.status === 'Under offer')
      : out.filter((l) => l.status === status);
  }
  if (!blank(listingType)) out = out.filter((l) => l.listingType === listingType);
  if (!blank(propertyType)) out = out.filter((l) => l.propertyType === propertyType);
  const mb = numOrNull(minBeds);
  if (mb != null) out = out.filter((l) => typeof l.bedrooms === 'number' && l.bedrooms >= mb);
  const minP = numOrNull(minPrice);
  if (minP != null) out = out.filter((l) => typeof l.price === 'number' && l.price >= minP);
  const maxP = numOrNull(maxPrice);
  if (maxP != null) out = out.filter((l) => typeof l.price === 'number' && l.price <= maxP);
  if (stale != null && stale !== '' && truthy(stale)) {
    const ids = new Set(staleListings(out, now, numOrNull(staleDays) ?? 14).map((s) => s.listing.id));
    out = out.filter((l) => ids.has(l.id));
  }
  return out;
}

export function sortListings(listings, sort = 'updated') {
  const out = [...(listings || [])];
  const price = (l) => (typeof l.price === 'number' ? l.price : 0);
  switch (sort) {
    case 'price-asc': return out.sort((a, b) => price(a) - price(b));
    case 'price-desc': return out.sort((a, b) => price(b) - price(a));
    // SPEC-GAP: 'bedrooms' sorts most bedrooms first.
    case 'bedrooms': return out.sort((a, b) => (b.bedrooms ?? -1) - (a.bedrooms ?? -1));
    case 'activity': return out.sort(asc((l) => l.lastActivityAt ?? l.createdAt));
    case 'created': return out.sort(desc((l) => l.createdAt));
    case 'updated':
    default: return out.sort(desc((l) => l.updatedAt));
  }
}

export function filterLeads(leads, { q, stage, intent, temperature, source, noConsent, active } = {}) {
  let out = [...(leads || [])];
  const needle = q == null ? '' : String(q).trim().toLowerCase();
  if (needle) {
    const qDigits = needle.replace(/\D/g, '');
    out = out.filter((l) =>
      ['name', 'phone', 'phoneNorm', 'email', 'remarks'].some((f) => includesCI(l[f], needle)) ||
      // SPEC-GAP: digit matching against phoneNorm needs at least 3 digits in q.
      (qDigits.length >= 3 && l.phoneNorm && l.phoneNorm.replace(/\D/g, '').includes(qDigits)));
  }
  if (!blank(stage)) {
    out = stage === 'active' ? out.filter(isActiveLead) : out.filter((l) => l.stage === stage);
  }
  if (!blank(intent)) out = out.filter((l) => l.intent === intent);
  if (!blank(temperature)) out = out.filter((l) => l.temperature === temperature);
  if (!blank(source)) out = out.filter((l) => l.source === source);
  if (noConsent != null && noConsent !== '' && truthy(noConsent)) out = out.filter((l) => !l.consentGiven);
  if (active != null && active !== '' && truthy(active)) out = out.filter(isActiveLead);
  return out;
}

export function sortLeads(leads, sort = 'updated') {
  const out = [...(leads || [])];
  const updatedDesc = desc((l) => l.updatedAt);
  const budget = (l) => (typeof l.budgetMax === 'number' ? l.budgetMax : typeof l.budgetMin === 'number' ? l.budgetMin : -Infinity);
  switch (sort) {
    case 'name': return out.sort((a, b) => cmpStr(String(a.name ?? '').toLowerCase(), String(b.name ?? '').toLowerCase()));
    case 'temperature': return out.sort((a, b) => (TEMP_RANK[a.temperature] ?? 3) - (TEMP_RANK[b.temperature] ?? 3) || updatedDesc(a, b));
    case 'budget-desc': return out.sort((a, b) => {
      const x = budget(a); const y = budget(b);
      return x === y ? 0 : y > x ? 1 : -1;
    });
    case 'created': return out.sort(desc((l) => l.createdAt));
    // SPEC-GAP: 'activity' for leads = lastActivityAt ascending (least recently touched first), like listings.
    case 'activity': return out.sort(asc((l) => l.lastActivityAt ?? l.createdAt));
    case 'updated':
    default: return out.sort(updatedDesc);
  }
}
