// Enums, defaults, entity factories and validation (§3.1, §4, §5.3). Pure.
import { toISO, toDate, addMinutes } from './dates.js';
import { parseMoney } from './format.js';
import { normalizePhone } from './phone.js';
import { normalizeEmail } from './duplicates.js';

// ---- Enums (§3.1) ----
export const LISTING_TYPES = ['Sale', 'Rent'];
export const PROPERTY_TYPES = ['HDB', 'Condo', 'Landed', 'Commercial'];
export const TENURES = ['Freehold', '99-year', '999-year', 'NA'];
export const LISTING_STATUSES = ['Available', 'Under offer', 'Sold', 'Rented'];
export const LEAD_INTENTS = ['Buy', 'Rent'];
export const LEAD_SOURCES = ['Referral', 'PropertyGuru', '99.co', 'EdgeProp', 'Facebook', 'Instagram', 'TikTok', 'Walk-in', 'Signboard', 'Cold call', 'Door Knock Lead', 'Website', 'Other'];
export const TEMPERATURES = ['Hot', 'Warm', 'Cold'];
export const STAGES = ['New', 'Contacted', 'Viewing', 'Offer', 'Won', 'Lost'];
export const LOST_REASONS = ['Budget mismatch', 'Bought/rented elsewhere', 'Not responsive', 'Changed plans', 'Financing issue', 'Other'];
export const CONSENT_METHODS = ['Verbal', 'WhatsApp', 'Email', 'Written form', 'Other'];
export const VIEWING_OUTCOMES = ['Scheduled', 'Done', 'No-show', 'Rescheduled', 'Cancelled'];
export const FOLLOWUP_STATUSES = ['open', 'done'];
export const FOLLOWUP_SOURCES = ['manual', 'feedback', 'no-show'];
export const ACTIVITY_TYPES = ['create', 'edit', 'status', 'stage', 'viewing', 'viewing_outcome', 'feedback',
  'followup', 'followup_done', 'call', 'whatsapp', 'note', 'import', 'photo'];

export const INTENT_TO_LISTING_TYPE = { Buy: 'Sale', Rent: 'Rent' };

// ---- Settings (§4.7) ----
export const DEFAULT_SETTINGS = {
  agentName: '', agentPhone: '', matchTolerancePct: 10, defaultViewingMinutes: 30, staleDays: 14,
  viewingReminderMinutes: 60, autoLockMinutes: 5, notificationsEnabled: false, backupReminderDays: 7,
  lastBackupAt: null, notifiedKeys: [], pinHash: null, pinSalt: null, pinIterations: 1000,
  templatesSeeded: false, schemaVersion: 1,
};

export const LISTING_EDITABLE_FIELDS = ['address', 'unit', 'postalCode', 'listingType', 'price', 'bedrooms',
  'bathrooms', 'propertyType', 'sizeSqft', 'tenure', 'ownerName', 'ownerPhone', 'description'];

export const LEAD_EDITABLE_FIELDS = ['name', 'phone', 'email', 'source', 'intent', 'budgetMin', 'budgetMax',
  'minBedrooms', 'propertyTypes', 'temperature', 'remarks', 'consentGiven', 'consentDate', 'consentMethod',
  'consentNotes'];

// ---- Errors / ids ----
export class ValidationError extends Error {
  constructor(errors = {}, message) {
    super(message || Object.values(errors || {}).join('; ') || 'Validation failed');
    this.name = 'ValidationError';
    this.errors = errors || {};
  }
}

export function uid() {
  return globalThis.crypto.randomUUID();
}

// ---- Coercion helpers (internal) ----
function str(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}
function isBlank(v) {
  return v == null || (typeof v === 'string' && v.trim() === '');
}
/** null for blank; NaN for unparseable (so validation can report it) */
function num(v) {
  if (isBlank(v)) return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).trim().replace(/,/g, ''));
  return Number.isFinite(n) ? n : NaN;
}
function money(v) {
  if (isBlank(v)) return null;
  const n = parseMoney(typeof v === 'number' ? v : String(v));
  return n === null ? NaN : n;
}
function bool(v) {
  if (typeof v === 'boolean') return v;
  if (v == null) return false;
  if (typeof v === 'number') return v !== 0;
  return ['true', 'yes', 'y', '1', 'on'].includes(String(v).trim().toLowerCase());
}
function isoOrNull(v) {
  if (isBlank(v)) return null;
  try { return toISO(v); } catch { return v; } // keep invalid value so validation reports it
}
function isValidISO(v) {
  if (typeof v !== 'string') return false;
  try { toDate(v); return true; } catch { return false; }
}
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isInt = (n) => Number.isInteger(n);
const result = (errors) => ({ ok: Object.keys(errors).length === 0, errors });
function pick(obj, fields) {
  const out = {};
  for (const f of fields) if (obj && Object.prototype.hasOwnProperty.call(obj, f)) out[f] = obj[f];
  return out;
}
function throwIfInvalid({ ok, errors }) {
  if (!ok) throw new ValidationError(errors);
}
function createdAtFrom(input, at) {
  // SPEC-GAP: input.createdAt (e.g. from CSV import) is honoured when it is a valid date.
  if (!isBlank(input?.createdAt) && isValidISO(String(input.createdAt))) return toISO(input.createdAt);
  return at;
}

// ---- Listings ----
function normalizeListingFields(src) {
  const ownerPhone = str(src.ownerPhone);
  return {
    address: str(src.address),
    unit: str(src.unit),
    postalCode: str(src.postalCode),
    listingType: str(src.listingType),
    price: money(src.price),
    bedrooms: num(src.bedrooms),
    bathrooms: num(src.bathrooms),
    propertyType: str(src.propertyType),
    sizeSqft: num(src.sizeSqft),
    tenure: str(src.tenure),
    ownerName: str(src.ownerName),
    ownerPhone,
    ownerPhoneNorm: normalizePhone(ownerPhone),
    description: str(src.description),
  };
}

export function createListing(input = {}, now = new Date()) {
  const at = toISO(now);
  const createdAt = createdAtFrom(input, at);
  const status = str(input.status) || 'Available';
  const listing = {
    id: uid(),
    ...normalizeListingFields(input),
    status,
    statusHistory: [{ status, at: createdAt }],
    photos: Array.isArray(input.photos) ? input.photos.map((p) => ({ ...p })) : [],
    lastActivityAt: createdAt,
    createdAt,
    updatedAt: at,
  };
  throwIfInvalid(validateListing(listing));
  return listing;
}

export function validateListing(l) {
  const e = {};
  if (!str(l?.address)) e.address = 'Address is required';
  if (l?.postalCode != null && !/^\d{6}$/.test(String(l.postalCode))) e.postalCode = 'Postal code must be 6 digits';
  if (l?.listingType == null) e.listingType = 'Listing type is required';
  else if (!LISTING_TYPES.includes(l.listingType)) e.listingType = 'Invalid listing type';
  if (l?.price == null) e.price = 'Price is required';
  else if (!isNum(l.price)) e.price = 'Invalid price';
  else if (l.price <= 0) e.price = 'Price must be greater than 0';
  if (l?.bedrooms == null) e.bedrooms = 'Bedrooms is required';
  else if (!isInt(l.bedrooms) || l.bedrooms < 0 || l.bedrooms > 20) e.bedrooms = 'Bedrooms must be a whole number 0–20';
  if (l?.bathrooms != null && (!isInt(l.bathrooms) || l.bathrooms < 0 || l.bathrooms > 20)) e.bathrooms = 'Bathrooms must be a whole number 0–20';
  if (l?.propertyType != null && !PROPERTY_TYPES.includes(l.propertyType)) e.propertyType = 'Invalid property type';
  if (l?.sizeSqft != null && (!isNum(l.sizeSqft) || l.sizeSqft <= 0)) e.sizeSqft = 'Size must be greater than 0';
  if (l?.tenure != null && !TENURES.includes(l.tenure)) e.tenure = 'Invalid tenure';
  if (!LISTING_STATUSES.includes(l?.status)) e.status = 'Invalid status';
  else if (l.status === 'Sold' && l.listingType !== 'Sale') e.status = 'Sold is only valid for Sale listings';
  else if (l.status === 'Rented' && l.listingType !== 'Rent') e.status = 'Rented is only valid for Rent listings';
  if (!Array.isArray(l?.statusHistory) || l.statusHistory.length < 1) e.statusHistory = 'Status history is required';
  if (!Array.isArray(l?.photos)) e.photos = 'Photos must be a list';
  else if (l.photos.length > 8) e.photos = 'Maximum 8 photos';
  return result(e);
}

export function updateListingFields(listing, patch = {}, now = new Date()) {
  const merged = { ...listing, ...pick(patch, LISTING_EDITABLE_FIELDS) };
  const updated = {
    ...listing,
    ...normalizeListingFields(merged),
    updatedAt: toISO(now),
  };
  throwIfInvalid(validateListing(updated));
  return updated;
}

// ---- Leads ----
function propertyTypesFrom(v) {
  if (v == null || v === '') return [];
  const arr = Array.isArray(v) ? v : String(v).split(/[;,|]/);
  return arr.map((x) => str(x)).filter(Boolean);
}

function normalizeLeadFields(src) {
  const phone = str(src.phone);
  const email = str(src.email);
  return {
    name: str(src.name),
    phone,
    phoneNorm: normalizePhone(phone),
    email,
    emailNorm: normalizeEmail(email),
    source: str(src.source),
    intent: str(src.intent) || 'Buy',
    budgetMin: money(src.budgetMin),
    budgetMax: money(src.budgetMax),
    minBedrooms: num(src.minBedrooms),
    propertyTypes: propertyTypesFrom(src.propertyTypes),
    temperature: str(src.temperature) || 'Warm',
    remarks: str(src.remarks),
    consentGiven: bool(src.consentGiven),
    consentDate: str(src.consentDate),
    consentMethod: str(src.consentMethod),
    consentNotes: str(src.consentNotes),
  };
}

export function createLead(input = {}, now = new Date()) {
  const at = toISO(now);
  const createdAt = createdAtFrom(input, at);
  // SPEC-GAP: input.stage / input.lostReason are honoured (CSV import); default stage is 'New'.
  const stage = str(input.stage) || 'New';
  const lostReason = stage === 'Lost' ? str(input.lostReason) : null;
  const lead = {
    id: uid(),
    ...normalizeLeadFields(input),
    stage,
    stageHistory: [{ stage, at: createdAt, reason: lostReason }],
    stageChangedAt: createdAt,
    lostReason,
    lastActivityAt: createdAt,
    createdAt,
    updatedAt: at,
  };
  lead.remarksUpdatedAt = lead.remarks ? createdAt : null;
  throwIfInvalid(validateLead(lead));
  return lead;
}

export function validateLead(l) {
  const e = {};
  if (!str(l?.name)) e.name = 'Name is required';
  if (l?.phone != null && String(l.phone).trim() !== '' && !(l.phoneNorm || normalizePhone(l.phone))) e.phone = 'Invalid phone number';
  if (l?.email != null && String(l.email).trim() !== '' && !(l.emailNorm || normalizeEmail(l.email))) e.email = 'Invalid email address';
  if (l?.source != null && !LEAD_SOURCES.includes(l.source)) e.source = 'Invalid source';
  if (!LEAD_INTENTS.includes(l?.intent)) e.intent = 'Intent is required';
  if (l?.budgetMin != null && (!isNum(l.budgetMin) || l.budgetMin < 0)) e.budgetMin = 'Min budget must be a number ≥ 0';
  if (l?.budgetMax != null && (!isNum(l.budgetMax) || l.budgetMax < 0)) e.budgetMax = 'Max budget must be a number ≥ 0';
  else if (isNum(l?.budgetMin) && isNum(l?.budgetMax) && l.budgetMax < l.budgetMin) e.budgetMax = 'Max budget must be ≥ min budget';
  if (l?.minBedrooms != null && (!isInt(l.minBedrooms) || l.minBedrooms < 0 || l.minBedrooms > 20)) e.minBedrooms = 'Min bedrooms must be a whole number 0–20';
  if (!Array.isArray(l?.propertyTypes)) e.propertyTypes = 'Property types must be a list';
  else if (l.propertyTypes.some((t) => !PROPERTY_TYPES.includes(t))) e.propertyTypes = 'Invalid property type';
  if (!TEMPERATURES.includes(l?.temperature)) e.temperature = 'Invalid temperature';
  if (!STAGES.includes(l?.stage)) e.stage = 'Invalid stage';
  else if (l.stage === 'Lost' && !str(l.lostReason)) e.lostReason = 'Lost reason is required';
  if (l?.consentMethod != null && !CONSENT_METHODS.includes(l.consentMethod)) e.consentMethod = 'Invalid consent method';
  if (l?.consentDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(l.consentDate))) e.consentDate = 'Consent date must be YYYY-MM-DD';
  if (l?.consentGiven === true) {
    if (l.consentDate == null) e.consentDate = 'Consent date is required';
    if (l.consentMethod == null) e.consentMethod = 'Consent method is required';
  }
  return result(e);
}

export function updateLeadFields(lead, patch = {}, now = new Date()) {
  const merged = { ...lead, ...pick(patch, LEAD_EDITABLE_FIELDS) };
  const updated = {
    ...lead,
    ...normalizeLeadFields(merged),
    updatedAt: toISO(now),
  };
  // Remarks hold the latest status/action on the lead; remember when they last changed.
  if (updated.remarks !== (lead.remarks ?? null)) updated.remarksUpdatedAt = updated.remarks ? toISO(now) : null;
  else if (updated.remarksUpdatedAt === undefined) updated.remarksUpdatedAt = null;
  throwIfInvalid(validateLead(updated));
  return updated;
}

// ---- Viewings ----
export function createViewing(input = {}, now = new Date(), settings) {
  const at = toISO(now);
  const durationMin = isBlank(input.durationMin)
    ? (settings?.defaultViewingMinutes ?? 30)
    : num(input.durationMin);
  const startAt = isoOrNull(input.startAt);
  let endAt = null;
  if (isValidISO(startAt) && isNum(durationMin)) endAt = addMinutes(startAt, durationMin).toISOString();
  const v = {
    id: uid(),
    leadId: str(input.leadId),
    listingId: str(input.listingId),
    startAt,
    durationMin,
    endAt,
    outcome: str(input.outcome) || 'Scheduled',
    outcomeAt: isoOrNull(input.outcomeAt),
    notes: str(input.notes),
    feedback: input.feedback ?? null,
    followupId: str(input.followupId),
    rescheduledFromId: str(input.rescheduledFromId),
    rescheduledToId: str(input.rescheduledToId),
    createdAt: at,
    updatedAt: at,
  };
  throwIfInvalid(validateViewing(v));
  return v;
}

export function validateViewing(v) {
  const e = {};
  if (!str(v?.leadId)) e.leadId = 'Lead is required';
  if (!str(v?.listingId)) e.listingId = 'Listing is required';
  if (v?.startAt == null) e.startAt = 'Start time is required';
  else if (!isValidISO(v.startAt)) e.startAt = 'Invalid start time';
  if (!isInt(v?.durationMin) || v.durationMin < 5 || v.durationMin > 480) e.durationMin = 'Duration must be 5–480 minutes';
  if (!VIEWING_OUTCOMES.includes(v?.outcome)) e.outcome = 'Invalid outcome';
  return result(e);
}

// ---- Follow-ups ----
export function createFollowup(input = {}, now = new Date()) {
  const at = toISO(now);
  const f = {
    id: uid(),
    title: str(input.title),
    dueAt: isoOrNull(input.dueAt),
    status: str(input.status) || 'open',
    doneAt: isoOrNull(input.doneAt),
    leadId: str(input.leadId),
    listingId: str(input.listingId),
    viewingId: str(input.viewingId),
    source: str(input.source) || 'manual',
    notes: str(input.notes),
    createdAt: at,
    updatedAt: at,
  };
  throwIfInvalid(validateFollowup(f));
  return f;
}

export function validateFollowup(f) {
  const e = {};
  if (!str(f?.title)) e.title = 'Title is required';
  if (f?.dueAt == null) e.dueAt = 'Due date is required';
  else if (!isValidISO(f.dueAt)) e.dueAt = 'Invalid due date';
  if (!FOLLOWUP_STATUSES.includes(f?.status)) e.status = 'Invalid status';
  if (!FOLLOWUP_SOURCES.includes(f?.source)) e.source = 'Invalid source';
  if (!str(f?.leadId) && !str(f?.listingId)) e.leadId = 'Link a lead or a listing';
  return result(e);
}

// ---- Templates ----
export function createTemplate(input = {}, now = new Date()) {
  const at = toISO(now);
  const t = {
    id: uid(),
    name: str(input.name),
    body: input.body == null || String(input.body).trim() === '' ? null : String(input.body),
    isDefault: input.isDefault === true,
    createdAt: at,
    updatedAt: at,
  };
  throwIfInvalid(validateTemplate(t));
  return t;
}

export function validateTemplate(t) {
  const e = {};
  if (!str(t?.name)) e.name = 'Name is required';
  if (t?.body == null || String(t.body).trim() === '') e.body = 'Message is required';
  return result(e);
}

// ---- Diffs ----
function same(a, b) {
  if (a === b) return true;
  if ((a && typeof a === 'object') || (b && typeof b === 'object')) return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

/** -> [{ field, from, to }] for fields whose values differ (undefined treated as null) */
export function diffFields(before, after, fields) {
  const out = [];
  for (const field of fields || []) {
    const from = before?.[field] ?? null;
    const to = after?.[field] ?? null;
    if (!same(from, to)) out.push({ field, from, to });
  }
  return out;
}
