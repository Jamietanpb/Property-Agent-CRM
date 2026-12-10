// RFC 4180 CSV parse/serialise and lead/listing CSV mapping (§5.12). Pure.
import { parseMoney } from './format.js';
import { toISO } from './dates.js';
import {
  createLead, createListing, ValidationError,
  LEAD_SOURCES, LEAD_INTENTS, PROPERTY_TYPES, TEMPERATURES, STAGES, CONSENT_METHODS,
  LISTING_TYPES, TENURES, LISTING_STATUSES,
} from './models.js';

export const LEAD_CSV_COLUMNS = ['name', 'phone', 'email', 'source', 'intent', 'budgetMin', 'budgetMax', 'minBedrooms',
  'propertyTypes', 'temperature', 'stage', 'lostReason', 'remarks', 'consentGiven', 'consentDate', 'consentMethod', 'createdAt'];
export const LISTING_CSV_COLUMNS = ['address', 'unit', 'postalCode', 'listingType', 'price', 'bedrooms', 'bathrooms',
  'propertyType', 'sizeSqft', 'tenure', 'ownerName', 'ownerPhone', 'status', 'description', 'createdAt'];

// ---------- Parse / serialise ----------
export function parseCSV(text) {
  let s = String(text ?? '');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStart = true; // at the start of a field (a quote here opens a quoted field)
  let pending = false; // something has been read since the last row end
  const endField = () => { row.push(field); field = ''; fieldStart = true; };
  const endRow = () => { endField(); rows.push(row); row = []; pending = false; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && fieldStart) { inQuotes = true; fieldStart = false; pending = true; continue; }
    if (c === ',') { endField(); pending = true; continue; }
    if (c === '\r') { if (s[i + 1] === '\n') i++; endRow(); continue; }
    if (c === '\n') { endRow(); continue; }
    field += c;
    fieldStart = false;
    pending = true;
  }
  if (pending || inQuotes) endRow(); // last line without newline; a trailing newline adds no empty row
  return rows;
}

function csvCell(v) {
  if (v == null) return '';
  let s = String(v);
  if (s.startsWith('=') || s.startsWith('@')) s = "'" + s; // formula-injection guard
  if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** CRLF-separated, no trailing line break. */
export function toCSV(rows) {
  return (rows || []).map((r) => (r || []).map(csvCell).join(',')).join('\r\n');
}

const KNOWN_COLUMNS = [...new Set([...LEAD_CSV_COLUMNS, ...LISTING_CSV_COLUMNS])];
const squash = (h) => String(h ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
const CANON = new Map(KNOWN_COLUMNS.map((c) => [squash(c), c]));
const isBlankRow = (r) => !r || r.every((c) => String(c ?? '').trim() === '');

function headerKeys(headerRow) {
  return headerRow.map((h) => CANON.get(squash(h)) ?? String(h ?? '').trim());
}

function rowToObject(keys, r) {
  const o = {};
  keys.forEach((k, i) => { if (k) o[k] = r[i] ?? ''; });
  return o;
}

/** Header names trimmed and mapped case-insensitively onto known column names. Blank rows skipped. */
export function rowsToObjects(rows) {
  if (!rows || !rows.length) return { headers: [], objects: [] };
  const headers = headerKeys(rows[0]);
  const objects = rows.slice(1).filter((r) => !isBlankRow(r)).map((r) => rowToObject(headers, r));
  return { headers, objects };
}

// ---------- Serialise entities ----------
const cell = (v) => (v == null ? '' : v);

export function leadsToCSV(leads) {
  const rows = [LEAD_CSV_COLUMNS];
  for (const l of leads || []) {
    rows.push(LEAD_CSV_COLUMNS.map((c) => {
      if (c === 'propertyTypes') return (l.propertyTypes || []).join(';');
      if (c === 'consentGiven') return l.consentGiven ? 'yes' : 'no';
      return cell(l[c]);
    }));
  }
  return toCSV(rows);
}

export function listingsToCSV(listings) {
  const rows = [LISTING_CSV_COLUMNS];
  for (const l of listings || []) rows.push(LISTING_CSV_COLUMNS.map((c) => cell(l[c])));
  return toCSV(rows);
}

// ---------- CSV -> inputs ----------
class RowError extends Error {}

const t = (v) => String(v ?? '').trim();
function enumCI(value, list, label) {
  const v = t(value);
  if (!v) return null;
  const hit = list.find((x) => x.toLowerCase() === v.toLowerCase());
  if (!hit) throw new RowError(`Invalid ${label}: ${v}`);
  return hit;
}
function moneyCell(value, label) {
  const v = t(value);
  if (!v) return null;
  const n = parseMoney(v);
  if (n === null) throw new RowError(`Invalid ${label}: ${v}`);
  return n;
}
function intCell(value, label) {
  const v = t(value);
  if (!v) return null;
  const n = Number(v.replace(/,/g, ''));
  if (!Number.isInteger(n)) throw new RowError(`Invalid ${label}: ${v}`);
  return n;
}
function numCell(value, label) {
  const v = t(value);
  if (!v) return null;
  const n = Number(v.replace(/,/g, ''));
  if (!Number.isFinite(n)) throw new RowError(`Invalid ${label}: ${v}`);
  return n;
}
function boolCell(value) {
  return ['yes', 'y', 'true', '1'].includes(t(value).toLowerCase());
}
function dateCell(value) {
  const v = t(value);
  if (!v) return null;
  try { return toISO(v); } catch { return null; } // invalid createdAt is ignored
}
function strCell(value) {
  const v = t(value);
  return v === '' ? null : v;
}
function messageOf(err) {
  if (err instanceof ValidationError) return Object.values(err.errors).join('; ') || err.message;
  return err?.message || String(err);
}

function convert(text, required, buildInput, validate) {
  const rows = parseCSV(text);
  const inputs = [];
  const errors = [];
  if (!rows.length) return { inputs, errors };
  const keys = headerKeys(rows[0]);
  const missingCols = required.filter((c) => !keys.includes(c));
  if (missingCols.length) {
    // SPEC-GAP: a missing required column is reported once with row 0 (the header).
    errors.push({ row: 0, message: `Missing required column(s): ${missingCols.join(', ')}` });
    return { inputs, errors };
  }
  rows.slice(1).forEach((r, i) => {
    if (isBlankRow(r)) return;
    const row = i + 1;
    try {
      const input = buildInput(rowToObject(keys, r));
      validate(input); // throws ValidationError for missing required / invalid values
      // Non-enumerable so it never leaks into records or equality checks; lets services report row numbers.
      Object.defineProperty(input, '_row', { value: row, enumerable: false });
      inputs.push(input);
    } catch (err) {
      errors.push({ row, message: messageOf(err) });
    }
  });
  return { inputs, errors };
}

/** -> { inputs, errors: [{row (1-based data row), message}] }. Each input carries a NON-enumerable `_row` (1-based data row). */
export function csvToLeadInputs(text) {
  return convert(text, ['name'], (o) => {
    const input = {
      name: strCell(o.name),
      phone: strCell(o.phone),
      email: strCell(o.email),
      source: enumCI(o.source, LEAD_SOURCES, 'source'),
      intent: enumCI(o.intent, LEAD_INTENTS, 'intent') || 'Buy',
      budgetMin: moneyCell(o.budgetMin, 'budgetMin'),
      budgetMax: moneyCell(o.budgetMax, 'budgetMax'),
      minBedrooms: intCell(o.minBedrooms, 'minBedrooms'),
      propertyTypes: t(o.propertyTypes)
        ? t(o.propertyTypes).split(/[;,|]/).map((x) => x.trim()).filter(Boolean).map((x) => enumCI(x, PROPERTY_TYPES, 'property type'))
        : [],
      temperature: enumCI(o.temperature, TEMPERATURES, 'temperature') || 'Warm',
      stage: enumCI(o.stage, STAGES, 'stage') || 'New',
      lostReason: strCell(o.lostReason),
      remarks: strCell(o.remarks),
      consentGiven: boolCell(o.consentGiven),
      consentDate: strCell(o.consentDate),
      consentMethod: enumCI(o.consentMethod, CONSENT_METHODS, 'consent method'),
      createdAt: dateCell(o.createdAt),
    };
    if (input.createdAt == null) delete input.createdAt;
    return input;
  }, (input) => createLead(input));
}

export function csvToListingInputs(text) {
  return convert(text, ['address', 'listingType', 'price', 'bedrooms'], (o) => {
    const input = {
      address: strCell(o.address),
      unit: strCell(o.unit),
      postalCode: strCell(o.postalCode),
      listingType: enumCI(o.listingType, LISTING_TYPES, 'listing type'),
      price: moneyCell(o.price, 'price'),
      bedrooms: intCell(o.bedrooms, 'bedrooms'),
      bathrooms: intCell(o.bathrooms, 'bathrooms'),
      propertyType: enumCI(o.propertyType, PROPERTY_TYPES, 'property type'),
      sizeSqft: numCell(o.sizeSqft, 'sizeSqft'),
      tenure: enumCI(o.tenure, TENURES, 'tenure'),
      ownerName: strCell(o.ownerName),
      ownerPhone: strCell(o.ownerPhone),
      status: enumCI(o.status, LISTING_STATUSES, 'status') || 'Available',
      description: strCell(o.description),
      createdAt: dateCell(o.createdAt),
    };
    if (input.createdAt == null) delete input.createdAt;
    return input;
  }, (input) => createListing(input));
}
