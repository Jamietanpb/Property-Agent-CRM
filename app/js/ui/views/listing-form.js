// Listing create / edit form (spec §6.4 `#/listings/new`, `#/listings/:id/edit`), incl. photos (≤ 8, compressed).
import { h, icon, setTitle } from '../dom.js';
import { getDB, emit } from '../state.js';
import { navigate } from '../router.js';
import { toast } from '../components/toast.js';
import { field, formValues, showErrors, clearErrors } from '../components/form.js';
import { compressImage } from '../photos.js';
import * as services from '../../core/services.js';
import { LISTING_TYPES, PROPERTY_TYPES, TENURES } from '../../core/models.js';
import { notFoundBlock, isNotFound, reportError, clearFieldErrorOnInput } from './lead-detail.js';

export const title = 'Listing';

const MAX_PHOTOS = 8;
const opt = (list, empty = '—') => [{ value: '', label: empty }, ...list];

/** Statuses valid for a listing type (§3.2). */
export function statusesFor(listingType) {
  return ['Available', 'Under offer', listingType === 'Rent' ? 'Rented' : 'Sold'];
}

export async function render(root, { params }) {
  const db = getDB();
  const editing = !!params.id;
  let listing = null;
  if (editing) {
    try {
      listing = (await services.getListingBundle(db, params.id)).listing;
    } catch (e) {
      if (!isNotFound(e)) throw e;
      setTitle('Edit listing');
      root.replaceChildren(notFoundBlock('Listing', '#/listings', 'Back to listings'));
      return undefined;
    }
  }
  const v = listing || {};
  const backHash = editing ? `#/listings/${listing.id}` : '#/listings';
  setTitle(editing ? 'Edit listing' : 'New listing', [], { back: backHash });

  // Photos: existing ones (edit) + newly compressed ones; removals of existing ones are applied on save.
  let photos = (v.photos || []).map((p) => ({ ...p, existing: true }));
  const removedIds = new Set();

  const photoGrid = h('div', { class: 'photo-grid', testid: 'photo-grid' });
  const photoStatus = h('p', { class: 'field-hint', testid: 'photo-status', 'aria-live': 'polite' });
  const fileInput = h('input', {
    type: 'file', accept: 'image/*', multiple: true, capture: 'environment', name: 'photos',
    id: 'f-photos', testid: 'photo-input', class: 'sr-only',
  });
  const addPhotoBtn = h('label', { class: 'btn btn-secondary', for: 'f-photos', testid: 'btn-add-photo', tabindex: '0', role: 'button',
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
  icon('camera'), 'Add photos');

  function drawPhotos() {
    photoGrid.replaceChildren(...photos.map((p, i) => h('div', { class: 'photo-item', testid: 'photo-item' },
      h('img', { src: p.dataUrl, alt: `Photo ${i + 1}` }),
      h('button', {
        type: 'button', class: 'btn', testid: 'btn-remove-photo', 'aria-label': `Remove photo ${i + 1}`,
        onClick: () => {
          if (p.existing) removedIds.add(p.id);
          photos = photos.filter((x) => x !== p);
          drawPhotos();
        },
      }, icon('x', { size: 18 })))));
    photoGrid.hidden = photos.length === 0;
    const full = photos.length >= MAX_PHOTOS;
    fileInput.disabled = full;
    addPhotoBtn.setAttribute('aria-disabled', String(full));
    addPhotoBtn.classList.toggle('is-disabled', full);
    photoStatus.textContent = `${photos.length} of ${MAX_PHOTOS} photos${full ? ' (maximum reached)' : ''}. Photos are compressed and stored on this device.`;
  }

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!files.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) toast(`Only ${MAX_PHOTOS} photos per listing — added the first ${Math.max(room, 0)}.`, { type: 'error' });
    photoStatus.textContent = 'Compressing…';
    let failed = 0;
    for (const file of files.slice(0, Math.max(room, 0))) {
      try {
        const p = await compressImage(file);
        photos.push({ ...p, existing: false });
      } catch (e) {
        console.warn('Photo could not be read', e);
        failed++;
      }
    }
    if (failed) toast(`${failed} file${failed === 1 ? '' : 's'} could not be read as an image.`, { type: 'error' });
    drawPhotos();
  });

  const typeValue = v.listingType || 'Sale';
  const statusField = editing ? null : field({ label: 'Status', name: 'status', type: 'select', options: statusesFor(typeValue), value: 'Available' });
  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save' }, icon('check'), editing ? 'Save changes' : 'Save listing');

  const form = h('form', { class: 'form', novalidate: true, testid: 'listing-form', autocomplete: 'off' },
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'Property'),
      field({ label: 'Address', name: 'address', required: true, value: v.address || '', placeholder: 'e.g. 123 Tampines St 11' }),
      h('div', { class: 'field-row' },
        field({ label: 'Unit', name: 'unit', value: v.unit || '', placeholder: '#08-123' }),
        field({ label: 'Postal code', name: 'postalCode', value: v.postalCode || '', attrs: { inputmode: 'numeric', maxlength: 6, pattern: '\\d{6}' }, placeholder: '6 digits' })),
      h('div', { class: 'field-row' },
        field({ label: 'Sale or rent', name: 'listingType', type: 'select', required: true, options: LISTING_TYPES, value: typeValue }),
        statusField),
      h('div', { class: 'field-row' },
        field({ label: 'Price (S$)', name: 'price', type: 'money', required: true, value: v.price != null ? String(v.price) : '', placeholder: 'e.g. 1.25m' }),
        field({ label: 'Property type', name: 'propertyType', type: 'select', options: opt(PROPERTY_TYPES), value: v.propertyType || '' })),
      h('div', { class: 'field-row' },
        field({ label: 'Bedrooms', name: 'bedrooms', type: 'number', required: true, value: v.bedrooms ?? '', attrs: { min: 0, max: 20, step: 1 }, hint: '0 = studio' }),
        field({ label: 'Bathrooms', name: 'bathrooms', type: 'number', value: v.bathrooms ?? '', attrs: { min: 0, max: 20, step: 1 } })),
      h('div', { class: 'field-row' },
        field({ label: 'Size (sqft)', name: 'sizeSqft', type: 'number', value: v.sizeSqft ?? '', attrs: { min: 1, step: 1 } }),
        field({ label: 'Tenure', name: 'tenure', type: 'select', options: opt(TENURES), value: v.tenure || '' })),
      field({ label: 'Description', name: 'description', type: 'textarea', value: v.description || '' })),
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'Owner'),
      h('div', { class: 'field-row' },
        field({ label: 'Owner name', name: 'ownerName', value: v.ownerName || '' }),
        field({ label: 'Owner phone', name: 'ownerPhone', type: 'tel', value: v.ownerPhone || '', placeholder: '9123 4567' }))),
    h('section', { class: 'section form-section', testid: 'photos-section' },
      h('div', { class: 'section-head' }, h('h2', { class: 'section-title' }, 'Photos'), addPhotoBtn),
      fileInput,
      photoGrid,
      photoStatus),
    h('div', { class: 'form-actions' },
      h('a', { class: 'btn btn-secondary', href: backHash, testid: 'btn-cancel', onClick: (e) => { e.preventDefault(); navigate(backHash, { replace: true }); } }, 'Cancel'),
      saveBtn));

  const priceLabel = form.querySelector('label[for="f-price"]').firstChild;
  const onType = () => {
    const t = form.elements.listingType.value;
    priceLabel.textContent = t === 'Rent' ? 'Monthly rent (S$)' : 'Price (S$)';
    if (statusField) {
      const sel = form.elements.status;
      const keep = sel.value;
      sel.replaceChildren(...statusesFor(t).map((s) => h('option', { value: s }, s)));
      sel.value = statusesFor(t).includes(keep) ? keep : 'Available';
    }
  };
  form.elements.listingType.addEventListener('change', onType);
  onType();
  drawPhotos();

  clearFieldErrorOnInput(form);
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    saveBtn.disabled = true;
    clearErrors(form);
    const values = formValues(form);
    try {
      let saved;
      if (editing) {
        saved = await services.updateListing(db, listing.id, values);
        for (const id of removedIds) saved = await services.removeListingPhoto(db, listing.id, id);
        for (const p of photos.filter((x) => !x.existing)) {
          const { existing, ...photo } = p;
          saved = await services.addListingPhoto(db, listing.id, photo);
        }
      } else {
        const newPhotos = photos.map(({ existing, ...p }) => p);
        saved = await services.createListing(db, { ...values, photos: newPhotos });
      }
      emit('data-changed', { type: editing ? 'edit' : 'create' });
      toast(editing ? 'Listing updated' : 'Listing saved', { type: 'success' });
      navigate(`#/listings/${saved.id}`, { replace: true });
    } catch (err) {
      if (err?.name === 'ValidationError') showErrors(form, err.errors);
      else reportError(err, 'Could not save listing');
    } finally {
      busy = false;
      saveBtn.disabled = false;
    }
  });

  root.replaceChildren(h('div', { class: 'page' }, form));
  if (!editing) setTimeout(() => form.elements.address.focus(), 0);
  return undefined;
}
