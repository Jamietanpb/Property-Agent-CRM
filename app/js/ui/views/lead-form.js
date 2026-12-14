// Lead create / edit form (spec §6.4 `#/leads/new`, `#/leads/:id/edit`), with the duplicate flow (§3.9).
import { h, icon, setTitle, fmt } from '../dom.js';
import { getDB, emit } from '../state.js';
import { navigate } from '../router.js';
import { toast } from '../components/toast.js';
import { field, checkboxGroup, formValues, showErrors, clearErrors } from '../components/form.js';
import * as services from '../../core/services.js';
import { LEAD_SOURCES, LEAD_INTENTS, TEMPERATURES, PROPERTY_TYPES, CONSENT_METHODS } from '../../core/models.js';
import { notFoundBlock, isNotFound, reportError, clearFieldErrorOnInput } from './lead-detail.js';

export const title = 'Lead';

const opt = (list, empty = '—') => [{ value: '', label: empty }, ...list];

function moneyValue(n) {
  return n == null ? '' : String(n);
}

export async function render(root, { params }) {
  const db = getDB();
  const editing = !!params.id;
  let lead = null;
  if (editing) {
    try {
      lead = (await services.getLeadBundle(db, params.id)).lead;
    } catch (e) {
      if (!isNotFound(e)) throw e;
      setTitle('Edit lead');
      root.replaceChildren(notFoundBlock('Lead', '#/leads', 'Back to leads'));
      return undefined;
    }
  }
  const v = lead || {};
  const backHash = editing ? `#/leads/${lead.id}` : '#/leads';
  setTitle(editing ? 'Edit lead' : 'New lead', [], { back: backHash });

  const consentOn = !!v.consentGiven;
  const consentFields = h('div', { class: 'form-section', testid: 'consent-fields', hidden: !consentOn },
    h('div', { class: 'field-row' },
      field({ label: 'Consent date', name: 'consentDate', type: 'date', required: true, value: v.consentDate || fmt.toDateInputValue(new Date()) }),
      field({ label: 'How was consent given?', name: 'consentMethod', type: 'select', required: true, options: opt(CONSENT_METHODS, 'Choose…'), value: v.consentMethod || '' })),
    field({ label: 'Consent notes', name: 'consentNotes', type: 'textarea', value: v.consentNotes || '' }));

  const budgetHint = h('p', { class: 'field-hint', testid: 'budget-hint' });
  const dupBox = h('div', { testid: 'dup-box' });
  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save' }, icon('check'), editing ? 'Save changes' : 'Save lead');

  const form = h('form', { class: 'form', novalidate: true, testid: 'lead-form', autocomplete: 'off' },
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'Contact'),
      field({ label: 'Name', name: 'name', required: true, value: v.name || '', attrs: { autocomplete: 'off', autocapitalize: 'words' } }),
      h('div', { class: 'field-row' },
        field({ label: 'Phone', name: 'phone', type: 'tel', value: v.phone || '', placeholder: '9123 4567', hint: 'SG numbers get +65 automatically' }),
        field({ label: 'Email', name: 'email', type: 'email', value: v.email || '' })),
      field({ label: 'Source', name: 'source', type: 'select', options: opt(LEAD_SOURCES), value: v.source || '' })),
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'Requirements'),
      h('div', { class: 'field-row' },
        field({ label: 'Intent', name: 'intent', type: 'select', required: true, options: LEAD_INTENTS, value: v.intent || 'Buy' }),
        field({ label: 'Temperature', name: 'temperature', type: 'select', required: true, options: TEMPERATURES, value: v.temperature || 'Warm' })),
      h('div', { class: 'field-row' },
        field({ label: 'Min budget (S$)', name: 'budgetMin', type: 'money', value: moneyValue(v.budgetMin), placeholder: 'e.g. 800k' }),
        field({ label: 'Max budget (S$)', name: 'budgetMax', type: 'money', value: moneyValue(v.budgetMax), placeholder: 'e.g. 1.2m' })),
      budgetHint,
      field({ label: 'Min bedrooms', name: 'minBedrooms', type: 'number', value: v.minBedrooms ?? '', attrs: { min: 0, max: 20, step: 1 }, hint: '0 = studio. Leave blank for any.' }),
      checkboxGroup({ label: 'Property types (none = any)', name: 'propertyTypes', options: PROPERTY_TYPES, values: v.propertyTypes || [] }),
      field({ label: 'Remarks', name: 'remarks', type: 'textarea', value: v.remarks || '', placeholder: 'e.g. Called, no answer. WhatsApped 14 Dec.', hint: 'Latest status or action on this lead. Shown on the Leads list.' })),
    h('section', { class: 'section form-section' },
      h('h2', { class: 'section-title' }, 'PDPA consent'),
      field({ label: 'Consent given to be contacted', name: 'consentGiven', type: 'checkbox', value: consentOn }),
      consentFields),
    dupBox,
    h('div', { class: 'form-actions' },
      h('a', { class: 'btn btn-secondary', href: backHash, testid: 'btn-cancel', onClick: (e) => { e.preventDefault(); navigate(backHash, { replace: true }); } }, 'Cancel'),
      saveBtn));

  // Disabled controls are skipped by formValues, so hidden consent fields never block a save.
  const setConsentVisible = (on) => {
    consentFields.hidden = !on;
    for (const el of consentFields.querySelectorAll('input, select, textarea')) el.disabled = !on;
  };
  setConsentVisible(consentOn);
  form.elements.consentGiven.addEventListener('change', (e) => setConsentVisible(e.target.checked));

  const updateBudgetLabels = () => {
    const rent = form.elements.intent.value === 'Rent';
    form.querySelector('label[for="f-budgetMin"]').firstChild.textContent = rent ? 'Min rent (S$/mo)' : 'Min budget (S$)';
    form.querySelector('label[for="f-budgetMax"]').firstChild.textContent = rent ? 'Max rent (S$/mo)' : 'Max budget (S$)';
    budgetHint.textContent = rent ? 'Monthly rent. You can type 3.5k.' : 'You can type 1.2m or 800k.';
  };
  form.elements.intent.addEventListener('change', updateBudgetLabels);
  updateBudgetLabels();

  function showDuplicates(duplicates, values) {
    dupBox.replaceChildren(h('div', { class: 'alert alert-warn', testid: 'dup-warning', role: 'alert' },
      h('p', { class: 'alert-title' }, icon('alert', { size: 18 }), ' Possible duplicate'),
      h('p', { class: 'small' }, 'A lead with the same phone or email already exists.'),
      h('ul', { class: 'list' }, duplicates.map(({ lead: d, matchedOn }) => h('li', { class: 'row', testid: 'dup-item' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, h('span', {}, d.name)),
          h('div', { class: 'row-sub' }, `Same ${matchedOn.join(' & ')} · ${[d.phone && fmt.formatPhone(d.phone), d.email].filter(Boolean).join(' · ')} · ${d.stage}`)),
        h('div', { class: 'row-actions' },
          h('a', { class: 'btn btn-secondary btn-sm', href: `#/leads/${d.id}`, testid: 'dup-open' }, 'Open'))))),
      h('div', { class: 'cluster' },
        h('button', { type: 'button', class: 'btn btn-primary', testid: 'btn-save-anyway', onClick: () => save(values, true) }, 'Save anyway'),
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => dupBox.replaceChildren() }, 'Dismiss'))));
    dupBox.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  clearFieldErrorOnInput(form);
  let busy = false;
  async function save(values, allowDuplicate = false) {
    if (busy) return;
    busy = true;
    saveBtn.disabled = true;
    clearErrors(form);
    try {
      const res = editing
        ? await services.updateLead(db, lead.id, values, { allowDuplicate })
        : await services.createLead(db, values, { allowDuplicate });
      if (!res.lead) {
        showDuplicates(res.duplicates, values);
        return;
      }
      dupBox.replaceChildren();
      emit('data-changed', { type: editing ? 'edit' : 'create' });
      toast(editing ? 'Lead updated' : 'Lead saved', { type: 'success' });
      navigate(`#/leads/${res.lead.id}`, { replace: true });
    } catch (e) {
      if (e?.name === 'ValidationError') showErrors(form, e.errors);
      else reportError(e, 'Could not save lead');
    } finally {
      busy = false;
      saveBtn.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const values = formValues(form);
    if (!values.consentGiven) {
      // SPEC-GAP: unticking consent clears the consent details so the record does not claim a date/method.
      values.consentDate = null;
      values.consentMethod = null;
      values.consentNotes = null;
    }
    if (!Array.isArray(values.propertyTypes)) values.propertyTypes = [];
    save(values, false);
  });
  // Edits to phone/email invalidate an earlier duplicate warning.
  for (const n of ['phone', 'email']) form.elements[n].addEventListener('input', () => dupBox.replaceChildren());

  root.replaceChildren(editing ? form : h('div', { class: 'page' }, form));
  if (!editing) setTimeout(() => form.elements.name.focus(), 0);
  return undefined;
}
