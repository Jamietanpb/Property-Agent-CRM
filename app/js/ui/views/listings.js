// Listings list (spec §6.4 `#/listings`): search, filters and sort kept in the query string.
import { h, icon, setTitle, statusChip, emptyState, debounce, fmt } from '../dom.js';
import { getDB, on, getSettingsCached, refreshSettings } from '../state.js';
import { setQuery } from '../router.js';
import { filterListings, sortListings } from '../../core/query.js';
import { staleListings } from '../../core/followups.js';
import { LISTING_STATUSES, LISTING_TYPES, PROPERTY_TYPES } from '../../core/models.js';

export const title = 'Listings';

const SORTS = [
  { value: 'updated', label: 'Last updated' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'bedrooms', label: 'Most bedrooms' },
  { value: 'activity', label: 'Least recent activity' },
  { value: 'created', label: 'Newest' },
];

function select(testid, label, options, value) {
  const el = h('select', { testid, 'aria-label': label, name: testid },
    options.map((o) => (typeof o === 'string' ? h('option', { value: o }, o) : h('option', { value: o.value }, o.label))));
  el.value = value ?? '';
  if (el.value !== String(value ?? '')) el.value = options[0].value ?? options[0];
  return el;
}

export function listingThumb(listing) {
  const p = listing.photos?.[0];
  return p
    ? h('img', { class: 'thumb', src: p.dataUrl, alt: '', loading: 'lazy', width: 64, height: 64 })
    : h('div', { class: 'thumb', 'aria-hidden': 'true' }, icon('building', { size: 26 }));
}

function listingRow(listing, staleDays) {
  const sub = [fmt.formatPrice(listing), fmt.formatBedrooms(listing.bedrooms), listing.propertyType, listing.sizeSqft ? fmt.formatSqft(listing.sizeSqft) : null]
    .filter(Boolean).join(' · ');
  return h('li', {},
    h('a', { class: 'row', href: `#/listings/${listing.id}`, testid: 'listing-row', dataset: { id: listing.id } },
      listingThumb(listing),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, h('span', {}, listing.address + (listing.unit ? ` ${listing.unit}` : ''))),
        h('div', { class: 'row-sub', testid: 'listing-row-sub' }, sub),
        h('div', { class: 'row-sub small' }, `${listing.listingType}${listing.postalCode ? ` · S(${listing.postalCode})` : ''}`)),
      h('div', { class: 'row-meta' },
        statusChip(listing.status),
        staleDays != null ? h('span', { class: 'badge badge-warn', testid: 'stale-badge' }, `Stale ${staleDays}d`) : null)));
}

export async function render(root, { query }) {
  const db = getDB();
  setTitle('Listings', [{ label: 'New listing', icon: 'plus', showLabel: true, href: '#/listings/new', testid: 'btn-new-listing', variant: 'primary' }]);
  const settings = getSettingsCached() || (await refreshSettings()) || {};

  const state = {
    q: query.q || '',
    status: query.status || 'active',
    listingType: query.type || '',
    propertyType: query.propertyType || '',
    minBeds: query.minBeds || '',
    stale: query.stale === '1' || query.stale === 'true',
    sort: query.sort || 'updated',
  };
  let listings = [];

  const search = h('input', {
    type: 'search', class: 'search', testid: 'search', name: 'q', value: state.q,
    placeholder: 'Search address, postal code, owner…', 'aria-label': 'Search listings', autocomplete: 'off',
  });
  const fStatus = select('filter-status', 'Status', [
    { value: 'active', label: 'Active listings' }, { value: 'all', label: 'All statuses' }, ...LISTING_STATUSES,
  ], state.status);
  const fType = select('filter-type', 'Sale or rent', [{ value: '', label: 'Sale & Rent' }, ...LISTING_TYPES], state.listingType);
  const fProp = select('filter-property-type', 'Property type', [{ value: '', label: 'Any type' }, ...PROPERTY_TYPES], state.propertyType);
  const fBeds = select('filter-min-beds', 'Minimum bedrooms', [
    { value: '', label: 'Any bedrooms' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}+ beds` })),
  ], state.minBeds);
  const fStale = h('input', { type: 'checkbox', testid: 'filter-stale', name: 'stale', checked: state.stale });
  const sortSel = select('sort', 'Sort', SORTS, state.sort);

  const count = h('span', { class: 'count', testid: 'listing-count', 'aria-live': 'polite' });
  const listBox = h('div', { testid: 'listing-list' });

  function apply() {
    const staleDays = settings.staleDays ?? 14;
    const now = new Date();
    const staleMap = new Map(staleListings(listings, now, staleDays).map((s) => [s.listing.id, s.daysSince]));
    const filtered = sortListings(filterListings(listings, {
      q: state.q, status: state.status, listingType: state.listingType, propertyType: state.propertyType,
      minBeds: state.minBeds, stale: state.stale, now, staleDays,
    }), state.sort);
    count.textContent = `${filtered.length} ${filtered.length === 1 ? 'listing' : 'listings'}`;
    if (!listings.length) {
      listBox.replaceChildren(emptyState('No listings yet. Add the properties you are marketing.',
        h('a', { class: 'btn btn-primary', href: '#/listings/new' }, icon('plus'), 'New listing')));
    } else if (!filtered.length) {
      listBox.replaceChildren(emptyState('No listings match these filters.',
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: resetFilters }, 'Clear filters')));
    } else {
      listBox.replaceChildren(h('ul', { class: 'list' }, filtered.map((l) => listingRow(l, staleMap.get(l.id) ?? null))));
    }
  }

  function syncQuery() {
    setQuery({
      q: state.q.trim() || null,
      status: state.status !== 'active' ? state.status : null,
      type: state.listingType || null,
      propertyType: state.propertyType || null,
      minBeds: state.minBeds || null,
      stale: state.stale ? '1' : null,
      sort: state.sort !== 'updated' ? state.sort : null,
    });
  }

  function resetFilters() {
    Object.assign(state, { q: '', status: 'all', listingType: '', propertyType: '', minBeds: '', stale: false });
    search.value = '';
    fStatus.value = 'all';
    fType.value = fProp.value = fBeds.value = '';
    fStale.checked = false;
    syncQuery();
    apply();
  }

  const onSearch = debounce(() => {
    state.q = search.value;
    syncQuery();
    apply();
  }, 200);
  search.addEventListener('input', onSearch);
  const bind = (el, key, read = () => el.value) => el.addEventListener('change', () => {
    state[key] = read();
    syncQuery();
    apply();
  });
  bind(fStatus, 'status');
  bind(fType, 'listingType');
  bind(fProp, 'propertyType');
  bind(fBeds, 'minBeds');
  bind(fStale, 'stale', () => fStale.checked);
  bind(sortSel, 'sort');

  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'toolbar', role: 'search' },
      search, fStatus, fType, fProp, fBeds,
      h('label', { class: 'check' }, fStale, h('span', {}, `Stale (${settings.staleDays ?? 14}d+)`)),
      sortSel),
    h('div', { class: 'cluster' }, count),
    listBox));

  async function load() {
    listings = await db.getAll('listings');
    apply();
  }
  await load();
  const off = on('data-changed', () => load().catch((e) => console.error(e)));
  return () => {
    onSearch.cancel();
    off();
  };
}
