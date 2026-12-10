// Schedule a viewing (spec §3.5, §6.4). Searchable lead/listing pickers, date/time/duration,
// double-booking warning (conflict-warning + btn-save-anyway).
import { h, fmt, setTitle, emptyState } from '../dom.js';
import { getDB, getSettingsCached } from '../state.js';
import { navigate } from '../router.js';
import { field, formValues, showErrors, clearErrors } from '../components/form.js';
import { toast } from '../components/toast.js';
import * as services from '../../core/services.js';

export const title = 'New viewing';

/**
 * Double-booking warning block (shared with viewing-detail's reschedule flow).
 * conflicts: viewing[]; maps give lead/listing names. Calls onChange / onSaveAnyway.
 */
export function conflictWarning(conflicts, { leads, listings, onChangeTime, onSaveAnyway }) {
  const nameOf = (id) => leads.get(id)?.name || '(deleted lead)';
  const addrOf = (id) => listings.get(id)?.address || '(deleted listing)';
  return h('div', { class: 'alert alert-warn', role: 'alert', testid: 'conflict-warning' },
    h('p', { class: 'alert-title' },
      conflicts.length === 1 ? 'This overlaps another viewing' : `This overlaps ${conflicts.length} viewings`),
    h('ul', { class: 'list' }, conflicts.map((c) =>
      h('li', { class: 'row', testid: 'conflict-row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' },
            h('span', {}, `${fmt.formatTime(c.startAt)}–${fmt.formatTime(c.endAt)} · ${nameOf(c.leadId)}`)),
          h('div', { class: 'row-sub' }, `${addrOf(c.listingId)} · ${fmt.formatDate(c.startAt)}`))))),
    h('p', { class: 'small', style: 'margin:0' }, 'You can only be in one place at a time. Change the time, or save anyway.'),
    h('div', { class: 'action-bar' },
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-change-time', onClick: onChangeTime }, 'Change time'),
      h('button', { type: 'button', class: 'btn btn-primary', testid: 'btn-save-anyway', onClick: onSaveAnyway }, 'Save anyway')));
}

function nextHourDefaults(now = new Date()) {
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return { date: fmt.toDateInputValue(d), time: fmt.toTimeInputValue(d) };
}

/** A <select> with a text filter above it. Options are rebuilt on input, keeping the selection. */
function pickerField({ label, name, testid, filterTestid, items, value, placeholder }) {
  const select = h('select', { id: `f-${name}`, name, testid, required: true });
  const filter = h('input', {
    type: 'search', class: 'search', id: `f-${name}-filter`, testid: filterTestid, placeholder,
    autocomplete: 'off', 'aria-label': `Filter ${label.toLowerCase()}`,
  });
  const build = () => {
    const q = filter.value.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const cur = select.value || value || '';
    const shown = items.filter((it) =>
      it.value === cur || !q || it.search.includes(q) || (digits.length >= 3 && it.digits.includes(digits)));
    select.replaceChildren(
      h('option', { value: '' }, shown.length ? `Choose ${label.toLowerCase()}…` : 'No matches'),
      ...shown.map((it) => h('option', { value: it.value }, it.label)));
    select.value = cur;
    // Auto-pick a single filter match for speed on the phone.
    if (q && !select.value) {
      const matches = shown.filter((it) => it.value !== cur);
      if (matches.length === 1) select.value = matches[0].value;
    }
  };
  filter.addEventListener('input', build);
  build();
  if (value) select.value = value;
  const wrap = h('div', { class: 'field' },
    h('label', { for: `f-${name}` }, label, h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')),
    items.length > 6 ? filter : null,
    select);
  return { wrap, select };
}

export async function render(root, { query = {} } = {}) {
  const db = getDB();
  const [leads, listings, settings] = await Promise.all([db.getAll('leads'), db.getAll('listings'), services.getSettings(db)]);
  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const listingMap = new Map(listings.map((l) => [l.id, l]));

  setTitle('New viewing');

  if (!leads.length || !listings.length) {
    root.appendChild(emptyState(
      !leads.length ? 'Add a lead first, then schedule a viewing.' : 'Add a listing first, then schedule a viewing.',
      h('a', { class: 'btn btn-primary', href: !leads.length ? '#/leads/new' : '#/listings/new' },
        !leads.length ? 'New lead' : 'New listing')));
    return undefined;
  }

  const activeFirst = (a, b, isActive) => (isActive(b) - isActive(a));
  const leadItems = [...leads]
    .sort((a, b) => activeFirst(a, b, (l) => l.stage !== 'Won' && l.stage !== 'Lost') || a.name.localeCompare(b.name))
    .map((l) => ({
      value: l.id,
      label: `${l.name}${l.phone ? ' · ' + fmt.formatPhone(l.phone) : ''}${l.stage === 'Won' || l.stage === 'Lost' ? ` (${l.stage})` : ''}`,
      search: [l.name, l.phone, l.email].filter(Boolean).join(' ').toLowerCase(),
      digits: String(l.phoneNorm || '').replace(/\D/g, ''),
    }));
  const listingItems = [...listings]
    .sort((a, b) => activeFirst(a, b, (l) => l.status === 'Available' || l.status === 'Under offer') || a.address.localeCompare(b.address))
    .map((l) => ({
      value: l.id,
      label: `${l.address}${l.unit ? ' ' + l.unit : ''} · ${fmt.formatPrice(l)}${l.status !== 'Available' ? ` (${l.status})` : ''}`,
      search: [l.address, l.unit, l.postalCode, l.ownerName].filter(Boolean).join(' ').toLowerCase(),
      digits: '',
    }));

  const leadPicker = pickerField({
    label: 'Lead', name: 'leadId', testid: 'lead-select', filterTestid: 'lead-filter', items: leadItems,
    value: leadMap.has(query.leadId) ? query.leadId : '', placeholder: 'Search leads by name or phone',
  });
  const listingPicker = pickerField({
    label: 'Listing', name: 'listingId', testid: 'listing-select', filterTestid: 'listing-filter', items: listingItems,
    value: listingMap.has(query.listingId) ? query.listingId : '', placeholder: 'Search listings by address',
  });

  const defaults = nextHourDefaults();
  const minutes = getSettingsCached()?.defaultViewingMinutes ?? settings.defaultViewingMinutes ?? 30;
  const warnBox = h('div', { class: 'conflict-slot' });
  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save' }, 'Schedule viewing');

  const form = h('form', { class: 'form', novalidate: true, testid: 'viewing-form', onSubmit: (e) => { e.preventDefault(); save(false); } },
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'Who and where'),
      leadPicker.wrap,
      listingPicker.wrap),
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'When'),
      h('div', { class: 'field-row' },
        field({ label: 'Date', name: 'date', type: 'date', value: defaults.date, required: true, testid: 'viewing-date' }),
        field({ label: 'Time', name: 'time', type: 'time', value: defaults.time, required: true, testid: 'viewing-time', attrs: { step: 300 } })),
      field({
        label: 'Duration (minutes)', name: 'durationMin', type: 'number', value: minutes, required: true, testid: 'viewing-duration',
        attrs: { min: 5, max: 480, step: 5 },
      }),
      field({ label: 'Notes', name: 'notes', type: 'textarea', placeholder: 'Access code, meeting point…', testid: 'viewing-notes' })),
    warnBox,
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-cancel', onClick: () => history.length > 1 ? history.back() : navigate('#/viewings') }, 'Cancel'),
      saveBtn));

  // Any change to the time clears a stale conflict warning.
  for (const n of ['date', 'time', 'durationMin', 'leadId', 'listingId']) {
    form.elements[n]?.addEventListener('change', () => warnBox.replaceChildren());
  }

  async function save(force) {
    clearErrors(form);
    const v = formValues(form);
    const errors = {};
    if (!v.leadId) errors.leadId = 'Choose a lead';
    if (!v.listingId) errors.listingId = 'Choose a listing';
    if (!v.date) errors.date = 'Date is required';
    if (!v.time) errors.time = 'Time is required';
    const dur = v.durationMin;
    if (dur == null || !Number.isInteger(dur) || dur < 5 || dur > 480) errors.durationMin = 'Duration must be 5–480 minutes';
    let startAt = null;
    if (!errors.date && !errors.time) {
      try {
        startAt = fmt.fromDateTimeInputs(v.date, v.time);
      } catch {
        errors.time = 'Invalid date or time';
      }
    }
    if (Object.keys(errors).length) {
      showErrors(form, errors);
      return;
    }
    saveBtn.disabled = true;
    try {
      const res = await services.scheduleViewing(db, {
        leadId: v.leadId, listingId: v.listingId, startAt, durationMin: dur, notes: v.notes,
      }, { force });
      if (!res.viewing) {
        warnBox.replaceChildren(conflictWarning(res.conflicts, {
          leads: leadMap,
          listings: listingMap,
          onChangeTime: () => {
            warnBox.replaceChildren();
            form.elements.time.focus();
          },
          onSaveAnyway: () => save(true),
        }));
        warnBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      toast(`Viewing scheduled for ${fmt.formatDateTime(res.viewing.startAt)}`, { type: 'success' });
      navigate(`#/viewings/${encodeURIComponent(res.viewing.id)}?scheduled=1`, { replace: true });
    } catch (e) {
      if (e?.errors) {
        const { startAt: se, ...rest } = e.errors;
        showErrors(form, { ...rest, ...(se ? { time: se } : {}) });
      } else {
        console.error(e);
        toast(e?.message || 'Could not schedule the viewing', { type: 'error' });
      }
    } finally {
      if (saveBtn.isConnected) saveBtn.disabled = false;
    }
  }

  root.appendChild(h('div', { class: 'page', style: 'max-width:720px' }, form));
  return undefined;
}
