// Listing detail (spec §6.4 `#/listings/:id`).
import { h, icon, setTitle, statusChip, tempChip, outcomeChip, chip, emptyState, fmt } from '../dom.js';
import { getDB, on, emit, getSettingsCached, refreshSettings } from '../state.js';
import { navigate } from '../router.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { renderTimeline } from '../components/timeline.js';
import { callNumber, openWhatsApp, whatsappButton } from '../contact.js';
import * as services from '../../core/services.js';
import { staleListings } from '../../core/followups.js';
import { telLink, waLink } from '../../core/phone.js';
import {
  section, notFoundBlock, isNotFound, reportError, openNoteModal, openFollowupModal, followupRow, matchRow,
} from './lead-detail.js';
import { statusesFor } from './listing-form.js';

export const title = 'Listing';

function kv(pairs) {
  return h('dl', { class: 'kv' }, pairs.filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v ?? '—')]));
}

function carousel(listing) {
  const photos = listing.photos || [];
  if (!photos.length) {
    return h('div', { class: 'empty', testid: 'carousel-empty' },
      icon('camera', { size: 28 }),
      h('p', {}, 'No photos yet.'),
      h('a', { class: 'btn btn-secondary btn-sm', href: `#/listings/${listing.id}/edit` }, 'Add photos'));
  }
  return h('div', { class: 'carousel', testid: 'carousel', tabindex: '0', 'aria-label': `${photos.length} photos, scroll sideways` },
    photos.map((p, i) => h('img', { src: p.dataUrl, alt: `Photo ${i + 1} of ${photos.length}`, loading: i ? 'lazy' : 'eager' })));
}

export async function render(root, { params }) {
  const db = getDB();
  let seq = 0;

  async function draw() {
    const my = ++seq;
    let bundle;
    let leads;
    try {
      [bundle, leads] = await Promise.all([services.getListingBundle(db, params.id), db.getAll('leads')]);
    } catch (e) {
      if (my !== seq) return;
      if (isNotFound(e)) {
        setTitle('Listing');
        root.replaceChildren(notFoundBlock('Listing', '#/listings', 'Back to listings'));
        return;
      }
      throw e;
    }
    if (my !== seq) return;
    const settings = getSettingsCached() || (await refreshSettings()) || {};
    const { listing, viewings, followups, activities, matches } = bundle;
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const now = new Date();
    const stale = staleListings([listing], now, settings.staleDays ?? 14)[0];

    setTitle(listing.address, [{ label: 'Edit', icon: 'edit', href: `#/listings/${listing.id}/edit`, testid: 'btn-edit-top' }]);

    // Status select (§3.2): only the statuses valid for the listing type.
    const statusSel = h('select', { id: 'status-select', testid: 'status-select', 'aria-label': 'Listing status' },
      statusesFor(listing.listingType).map((s) => h('option', { value: s }, s)));
    statusSel.value = listing.status;
    statusSel.addEventListener('change', async () => {
      const to = statusSel.value;
      statusSel.disabled = true;
      try {
        await services.setListingStatus(db, listing.id, to);
        emit('data-changed', { type: 'status' });
        toast(`Status: ${to}`, { type: 'success' });
      } catch (e) {
        statusSel.value = listing.status;
        reportError(e, 'Could not change status');
      } finally {
        statusSel.disabled = false;
      }
    });

    const head = h('section', { class: 'section detail-head', testid: 'listing-header' },
      h('h2', { testid: 'listing-address' }, listing.address + (listing.unit ? ` ${listing.unit}` : '')),
      h('div', { class: 'cluster' },
        statusChip(listing.status),
        chip(listing.listingType, listing.listingType === 'Sale' ? 'sale' : 'rent'),
        stale ? h('span', { class: 'badge badge-warn', testid: 'stale-badge' }, `Stale ${stale.daysSince}d`) : null),
      h('div', { class: 'cluster', style: 'font-size:1.25rem;font-weight:700', testid: 'listing-price' }, fmt.formatPrice(listing)),
      h('div', { class: 'field' },
        h('label', { for: 'status-select' }, 'Status'),
        statusSel),
      h('div', { class: 'action-bar' },
        h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-log-note', onClick: () => openNoteModal({ listingId: listing.id }) }, icon('note'), 'Note'),
        h('a', { class: 'btn btn-secondary', href: `#/viewings/new?listingId=${encodeURIComponent(listing.id)}`, testid: 'btn-schedule-viewing' }, icon('calendar'), 'Schedule viewing'),
        h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-add-followup', onClick: () => openFollowupModal({ listingId: listing.id }) }, icon('bell'), 'Follow-up'),
        h('a', { class: 'btn btn-secondary', href: `#/listings/${listing.id}/edit`, testid: 'btn-edit' }, icon('edit'), 'Edit')));

    const facts = section({ title: 'Key facts', testid: 'listing-facts' },
      kv([
        [listing.listingType === 'Rent' ? 'Monthly rent' : 'Price', fmt.formatPrice(listing)],
        ['Bedrooms', fmt.formatBedrooms(listing.bedrooms)],
        ['Bathrooms', listing.bathrooms != null ? String(listing.bathrooms) : null],
        ['Property type', listing.propertyType],
        ['Size', listing.sizeSqft ? fmt.formatSqft(listing.sizeSqft) : null],
        listing.sizeSqft && listing.listingType === 'Sale' ? ['Price psf', fmt.formatSGD(listing.price / listing.sizeSqft)] : null,
        ['Tenure', listing.tenure],
        ['Postal code', listing.postalCode],
        ['Description', listing.description ? h('span', { style: 'white-space:pre-line' }, listing.description) : null],
        ['Listed', fmt.formatDate(listing.createdAt)],
        ['Last activity', listing.lastActivityAt ? `${fmt.formatRelative(listing.lastActivityAt, now)} (${fmt.formatDate(listing.lastActivityAt)})` : null],
      ]));

    const hasOwnerPhone = !!telLink(listing.ownerPhone);
    const owner = section({ title: 'Owner', testid: 'listing-owner' },
      listing.ownerName || listing.ownerPhone
        ? h('div', { class: 'row', style: 'padding:0;min-height:0' },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, h('span', {}, listing.ownerName || 'Owner')),
            listing.ownerPhone ? h('div', { class: 'row-sub' }, fmt.formatPhone(listing.ownerPhone)) : null),
          hasOwnerPhone ? h('div', { class: 'row-actions' },
            h('a', {
              class: 'btn btn-icon btn-secondary btn-call', href: telLink(listing.ownerPhone), testid: 'btn-call-owner', title: 'Call owner',
              onClick: (e) => {
                e.preventDefault();
                callNumber(db, { phone: listing.ownerPhone, listingId: listing.id, summary: 'Called owner' });
              },
            }, icon('phone'), h('span', { class: 'sr-only' }, 'Call owner')),
            waLink(listing.ownerPhone) ? h('button', {
              type: 'button', class: 'btn btn-icon btn-secondary btn-wa', testid: 'btn-whatsapp-owner', title: 'WhatsApp owner',
              onClick: () => openWhatsApp(db, { listing, phone: listing.ownerPhone }),
            }, icon('whatsapp'), h('span', { class: 'sr-only' }, 'WhatsApp owner')) : null) : null)
        : emptyState('No owner details.'));

    const history = section({ title: 'Status history', testid: 'status-history', count: (listing.statusHistory || []).length },
      h('ol', { class: 'list' }, [...(listing.statusHistory || [])].reverse().map((s) => h('li', { class: 'row', testid: 'status-history-item', style: 'min-height:48px' },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, statusChip(s.status))),
        h('div', { class: 'row-meta' }, h('time', { datetime: s.at }, fmt.formatDateTime(s.at)))))));

    const open = followups.filter((f) => f.status === 'open');
    const fuSection = section({ title: 'Open follow-ups', testid: 'listing-followups', count: open.length },
      open.length
        ? h('ul', { class: 'list' }, open.map((f) => followupRow(f, { now, context: f.leadId ? leadById.get(f.leadId)?.name : null })))
        : emptyState('No open follow-ups.'));

    const vSection = section({
      title: 'Viewings', testid: 'listing-viewings', count: viewings.length,
      actions: h('a', { class: 'btn btn-ghost btn-sm', href: `#/viewings/new?listingId=${encodeURIComponent(listing.id)}` }, icon('plus', { size: 18 }), 'Schedule'),
    }, viewings.length
      ? h('ul', { class: 'list' }, viewings.map((v) => h('li', {},
        h('a', { class: 'row', href: `#/viewings/${v.id}`, testid: 'listing-viewing-row' },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, h('span', {}, leadById.get(v.leadId)?.name || '(deleted lead)')),
            h('div', { class: 'row-sub' }, fmt.formatDateTime(v.startAt), v.feedback ? ` · ★${v.feedback.rating}` : '')),
          h('div', { class: 'row-meta' }, outcomeChip(v.outcome))))))
      : emptyState('No viewings yet.'));

    const mSection = section({ title: 'Matching leads', testid: 'matches', count: matches.length },
      matches.length
        ? h('ul', { class: 'list' }, matches.map((m) => matchRow(m, {
          title: m.lead.name,
          href: `#/leads/${m.lead.id}`,
          sub: [`${m.lead.intent} · ${fmt.formatBudget(m.lead)}`, m.lead.stage].join(' · '),
          chips: tempChip(m.lead.temperature),
          actions: [
            h('a', {
              class: 'btn btn-secondary btn-sm', testid: 'btn-match-schedule',
              href: `#/viewings/new?leadId=${encodeURIComponent(m.lead.id)}&listingId=${encodeURIComponent(listing.id)}`,
            }, icon('calendar', { size: 18 }), 'Schedule viewing'),
            whatsappButton({ lead: m.lead, listing, templateName: 'New listing match', label: 'WhatsApp', testid: 'btn-match-whatsapp' }),
          ],
        })))
        : emptyState(listing.status === 'Sold' || listing.status === 'Rented'
          ? `This listing is ${listing.status.toLowerCase()}, so no matches are shown.`
          : 'No active leads match this listing yet.'));

    const tSection = section({ title: 'Timeline', testid: 'listing-timeline' }, renderTimeline(activities));

    const danger = h('section', { class: 'danger-zone', testid: 'listing-danger-zone' },
      h('h2', { class: 'section-title' }, 'Danger zone'),
      h('p', { class: 'small muted' }, 'Deleting removes this listing, its viewings, and follow-ups/notes that are not linked to a lead.'),
      h('button', {
        type: 'button', class: 'btn btn-danger', testid: 'btn-delete-listing',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Delete listing?',
            message: `Delete ${listing.address}${viewings.length ? ` and its ${viewings.length} viewing${viewings.length === 1 ? '' : 's'}` : ''}? This cannot be undone.`,
            confirmLabel: 'Delete listing',
            danger: true,
          });
          if (!ok) return;
          try {
            await services.deleteListing(db, listing.id);
            toast('Listing deleted', { type: 'success' });
            emit('data-changed', { type: 'delete' });
            navigate('#/listings', { replace: true });
          } catch (e) {
            reportError(e, 'Could not delete listing');
          }
        },
      }, icon('trash'), 'Delete listing'));

    root.replaceChildren(h('div', { class: 'page' },
      carousel(listing),
      head,
      h('div', { class: 'two-col' },
        h('div', { class: 'col-main' }, facts, owner, mSection, vSection, fuSection, history),
        h('div', { class: 'col-side' }, tSection)),
      danger));
  }

  await draw();
  const off = on('data-changed', () => draw().catch((e) => console.error(e)));
  return () => {
    seq++;
    off();
  };
}
