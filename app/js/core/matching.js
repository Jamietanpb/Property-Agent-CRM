// Lead <-> listing matching with hard filters and a 0–100 score (§3.3). Pure.
import { INTENT_TO_LISTING_TYPE } from './models.js';

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const TEMP_POINTS = { Hot: 5, Warm: 3, Cold: 0 };

export function evaluateMatch(lead, listing, { tolerancePct = 10 } = {}) {
  const tolPct = isNum(tolerancePct) ? tolerancePct : 10;
  const price = listing?.price;
  const hasMax = isNum(lead?.budgetMax);
  const hasMin = isNum(lead?.budgetMin);
  const hasMinBeds = isNum(lead?.minBedrooms);
  const prefTypes = Array.isArray(lead?.propertyTypes) ? lead.propertyTypes : [];
  // price <= budgetMax * (1 + tol), computed in integer-ish space to avoid float edge errors
  const withinTolerance = (p) => p * 100 <= lead.budgetMax * (100 + tolPct) + 1e-6;

  const failures = [];
  if (lead?.stage === 'Won' || lead?.stage === 'Lost') failures.push('Lead is Won/Lost');
  if (listing?.status !== 'Available' && listing?.status !== 'Under offer') failures.push('Listing not available');
  if (INTENT_TO_LISTING_TYPE[lead?.intent] !== listing?.listingType) failures.push('Intent mismatch (Buy vs Rent)');
  if (hasMax && !(isNum(price) && withinTolerance(price))) failures.push('Over budget');
  if (hasMin && !(isNum(price) && price >= lead.budgetMin)) failures.push('Under minimum budget');
  if (hasMinBeds && !(isNum(listing?.bedrooms) && listing.bedrooms >= lead.minBedrooms)) failures.push('Not enough bedrooms');
  if (prefTypes.length && !prefTypes.includes(listing?.propertyType)) failures.push('Property type not preferred');

  if (failures.length) return { ok: false, score: 0, reasons: [], warnings: [], failures };

  let score = 0;
  const reasons = [];
  const warnings = [];

  // Budget
  if (!hasMax && !hasMin) {
    score += 10;
    reasons.push('No budget set');
  } else if (!hasMax || price <= lead.budgetMax) {
    score += 40;
    reasons.push('Within budget');
  } else {
    score += 20;
    const pct = Math.round((price / lead.budgetMax - 1) * 100);
    reasons.push(`Over budget by ${pct}% (within ${tolPct}% tolerance)`);
    warnings.push('Over budget');
  }

  // Bedrooms
  if (!hasMinBeds) {
    score += 10;
    reasons.push('Bedrooms: no minimum');
  } else {
    const b = listing.bedrooms;
    score += b - lead.minBedrooms <= 1 ? 30 : 20;
    reasons.push(`${b} bedroom${b === 1 ? '' : 's'} (wants ${lead.minBedrooms}+)`);
  }

  // Property type
  if (prefTypes.length) {
    score += 15;
    reasons.push(`${listing.propertyType} matches preference`);
  } else {
    score += 5;
    reasons.push('Any property type');
  }

  // Status
  if (listing.status === 'Available') score += 10;
  else {
    // SPEC-GAP: 'Under offer' is listed both as the last reason and as a warning.
    reasons.push('Under offer');
    warnings.push('Under offer');
  }

  score += TEMP_POINTS[lead.temperature] ?? 0;
  return { ok: true, score: Math.max(0, Math.min(100, Math.round(score))), reasons, warnings, failures: [] };
}

export function matchListingsForLead(lead, listings, opts) {
  const out = [];
  for (const listing of listings || []) {
    const r = evaluateMatch(lead, listing, opts);
    if (r.ok) out.push({ listing, score: r.score, reasons: r.reasons, warnings: r.warnings });
  }
  return out.sort((a, b) => b.score - a.score || (a.listing.price ?? 0) - (b.listing.price ?? 0));
}

export function matchLeadsForListing(listing, leads, opts) {
  const out = [];
  for (const lead of leads || []) {
    const r = evaluateMatch(lead, listing, opts);
    if (r.ok) out.push({ lead, score: r.score, reasons: r.reasons, warnings: r.warnings });
  }
  const ts = (l) => String(l.updatedAt ?? '');
  return out.sort((a, b) => b.score - a.score || (ts(a.lead) < ts(b.lead) ? 1 : ts(a.lead) > ts(b.lead) ? -1 : 0));
}
