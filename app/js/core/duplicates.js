// Lead duplicate detection by normalised phone/email (§3.9). Name is never used.
import { normalizePhone } from './phone.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  return EMAIL_RE.test(s) ? s : null;
}

const phoneOf = (x) => (x?.phoneNorm != null ? x.phoneNorm : normalizePhone(x?.phone));
const emailOf = (x) => (x?.emailNorm != null ? x.emailNorm : normalizeEmail(x?.email));

/** -> [{ lead, matchedOn: ('phone'|'email')[] }] ; excludes the lead whose id === candidate.id */
export function findDuplicateLeads(candidate, leads) {
  const pn = phoneOf(candidate);
  const en = emailOf(candidate);
  const out = [];
  if (!pn && !en) return out;
  for (const lead of leads || []) {
    if (!lead) continue;
    if (candidate?.id != null && lead.id === candidate.id) continue;
    const matchedOn = [];
    if (pn && phoneOf(lead) === pn) matchedOn.push('phone');
    if (en && emailOf(lead) === en) matchedOn.push('email');
    if (matchedOn.length) out.push({ lead, matchedOn });
  }
  return out;
}

/**
 * Checks each candidate against existing leads first, then against earlier UNIQUE candidates.
 * -> { unique, duplicates: [{ index, candidate, duplicateOf, matchedOn }] }
 */
export function dedupeRows(candidates, existingLeads) {
  const unique = [];
  const duplicates = [];
  (candidates || []).forEach((candidate, index) => {
    const ex = findDuplicateLeads(candidate, existingLeads);
    if (ex.length) {
      duplicates.push({ index, candidate, duplicateOf: ex[0].lead, matchedOn: ex[0].matchedOn });
      return;
    }
    // Strip id so in-file rows are never excluded as "self".
    const { id: _ignored, ...probe } = candidate || {};
    const inFile = findDuplicateLeads(probe, unique);
    if (inFile.length) {
      duplicates.push({ index, candidate, duplicateOf: inFile[0].lead, matchedOn: inFile[0].matchedOn });
      return;
    }
    unique.push(candidate);
  });
  return { unique, duplicates };
}
