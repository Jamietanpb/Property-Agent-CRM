// WhatsApp message templates: context building and merge (§3.10, §5.13). Pure.
import { formatDate, formatDateTime } from './dates.js';
import { formatPrice, formatBudget, formatBedrooms, formatSqft } from './format.js';
import { formatPhone } from './phone.js';

export const TEMPLATE_FIELDS = ['lead.name', 'lead.firstName', 'lead.phone', 'lead.email', 'lead.budget',
  'listing.address', 'listing.price', 'listing.bedrooms', 'listing.type', 'listing.propertyType', 'listing.size',
  'viewing.time', 'viewing.date', 'agent.name', 'agent.phone'];

export const DEFAULT_TEMPLATES = [
  { name: 'Intro', body: "Hi {{lead.firstName}}, this is {{agent.name}}. Thanks for your enquiry! What kind of property are you looking for, and what's your budget?" },
  { name: 'Viewing confirmation', body: 'Hi {{lead.firstName}}, confirming our viewing at {{listing.address}} on {{viewing.time}}. See you there! – {{agent.name}}' },
  { name: 'Viewing reminder', body: 'Hi {{lead.firstName}}, a reminder of our viewing at {{listing.address}} on {{viewing.time}}. – {{agent.name}}' },
  { name: 'Post-viewing follow-up', body: 'Hi {{lead.firstName}}, thanks for viewing {{listing.address}} today. Any thoughts? Happy to arrange a second viewing. – {{agent.name}}' },
  { name: 'New listing match', body: 'Hi {{lead.firstName}}, a new listing may suit you: {{listing.address}}, {{listing.bedrooms}}, {{listing.price}}. Keen to view? – {{agent.name}}' },
];

const s = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim());
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** Flat map 'lead.name' -> string|null (null = missing). */
export function buildContext({ lead, listing, viewing, agent } = {}) {
  const name = s(lead?.name);
  const hasBudget = isNum(lead?.budgetMin) || isNum(lead?.budgetMax);
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  return {
    'lead.name': name,
    'lead.firstName': name ? name.split(/\s+/)[0] : null,
    'lead.phone': s(lead?.phone) ? formatPhone(lead.phone) : null,
    'lead.email': s(lead?.email),
    // SPEC-GAP: a lead with no budget renders lead.budget as missing rather than 'No budget'.
    'lead.budget': lead && hasBudget ? formatBudget(lead) : null,
    'listing.address': s(listing?.address),
    'listing.price': isNum(listing?.price) ? formatPrice(listing) : null,
    'listing.bedrooms': isNum(listing?.bedrooms) ? formatBedrooms(listing.bedrooms) : null,
    'listing.type': s(listing?.listingType),
    'listing.propertyType': s(listing?.propertyType),
    'listing.size': isNum(listing?.sizeSqft) ? formatSqft(listing.sizeSqft) : null,
    'viewing.time': viewing?.startAt ? safe(() => formatDateTime(viewing.startAt)) : null,
    'viewing.date': viewing?.startAt ? safe(() => formatDate(viewing.startAt)) : null,
    'agent.name': s(agent?.name),
    'agent.phone': s(agent?.phone) ? formatPhone(agent.phone) : null,
  };
}

/** '{{ path }}' placeholders; unknown/missing -> '' and listed in `missing` (deduped, in order). */
export function mergeTemplate(body, context = {}) {
  const missing = [];
  const text = String(body ?? '').replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, path) => {
    const v = Object.prototype.hasOwnProperty.call(context, path) ? context[path] : null;
    if (v == null || String(v) === '') {
      if (!missing.includes(path)) missing.push(path);
      return '';
    }
    return String(v);
  });
  return { text, missing };
}
