// Activity factory, change summaries and timeline sorting (§3.8, §5.10). Pure.
import { toISO } from './dates.js';
import { formatSGD } from './format.js';
import { ACTIVITY_TYPES, ValidationError, uid } from './models.js';

export const ACTIVITY_LABELS = {
  create: 'Created',
  edit: 'Edited',
  status: 'Status',
  stage: 'Stage',
  viewing: 'Viewing',
  viewing_outcome: 'Viewing outcome',
  feedback: 'Feedback',
  followup: 'Follow-up',
  followup_done: 'Follow-up done',
  call: 'Call',
  whatsapp: 'WhatsApp',
  note: 'Note',
  import: 'Imported',
  photo: 'Photo',
};

export const ACTIVITY_ICONS = {
  create: '✚',
  edit: '✎',
  status: '⚑',
  stage: '➜',
  viewing: '📅',
  viewing_outcome: '✔',
  feedback: '★',
  followup: '⏰',
  followup_done: '☑',
  call: '📞',
  whatsapp: '💬',
  note: '📝',
  import: '⇪',
  photo: '📷',
};

export function makeActivity({ type, leadId = null, listingId = null, viewingId = null, summary, meta = {} } = {}, now = new Date()) {
  const errors = {};
  if (!ACTIVITY_TYPES.includes(type)) errors.type = 'Invalid activity type';
  if (!leadId && !listingId) errors.leadId = 'Activity must link a lead or a listing';
  if (summary == null || String(summary).trim() === '') errors.summary = 'Summary is required';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const at = toISO(now);
  return {
    id: uid(),
    at,
    createdAt: at,
    type,
    leadId: leadId || null,
    listingId: listingId || null,
    viewingId: viewingId || null,
    summary: String(summary),
    meta: { ...(meta || {}) },
  };
}

const MONEY_FIELDS = new Set(['price', 'budgetMin', 'budgetMax']);
const MAX_LEN = 40;

function fmtValue(field, v) {
  if (v == null || v === '') return '—';
  if (MONEY_FIELDS.has(field) && typeof v === 'number') return formatSGD(v);
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  // SPEC-GAP: long text values (e.g. description) are truncated to 40 chars with '…'.
  return s.length > MAX_LEN ? s.slice(0, MAX_LEN - 1) + '…' : s;
}

/** 'Edited: price S$1,200,000 → S$1,150,000; bedrooms 3 → 4' (max 3, then '; +N more') */
export function summarizeChanges(changes) {
  const list = changes || [];
  if (!list.length) return 'Edited';
  const parts = list.slice(0, 3).map(({ field, from, to }) => `${field} ${fmtValue(field, from)} → ${fmtValue(field, to)}`);
  if (list.length > 3) parts.push(`+${list.length - 3} more`);
  return `Edited: ${parts.join('; ')}`;
}

/** at desc, then id asc. Returns a new array. */
export function sortTimeline(activities) {
  return [...(activities || [])].sort((a, b) => {
    if (a.at !== b.at) return a.at < b.at ? 1 : -1;
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });
}
