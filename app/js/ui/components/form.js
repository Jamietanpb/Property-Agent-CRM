// Form helpers (spec §6.5, UI-CONTRACT §4).
import { h } from '../dom.js';

const SKIP_TYPES = new Set(['submit', 'button', 'reset', 'image', 'file']);

/** Read a form into a plain object. See UI-CONTRACT §4 for the coercion rules. */
export function formValues(formEl) {
  const out = {};
  const controls = Array.from(formEl.elements).filter(
    (el) => el.name && !el.disabled && !SKIP_TYPES.has(el.type) && el.tagName !== 'FIELDSET' && el.tagName !== 'BUTTON',
  );
  const checkboxCount = {};
  for (const el of controls) if (el.type === 'checkbox') checkboxCount[el.name] = (checkboxCount[el.name] || 0) + 1;

  for (const el of controls) {
    const name = el.name;
    if (el.type === 'checkbox') {
      const asArray = checkboxCount[name] > 1 || el.hasAttribute('data-group');
      if (asArray) {
        if (!Array.isArray(out[name])) out[name] = [];
        if (el.checked) out[name].push(el.value);
      } else {
        out[name] = el.checked;
      }
    } else if (el.type === 'radio') {
      if (!(name in out)) out[name] = null;
      if (el.checked) out[name] = el.value;
    } else if (el.tagName === 'SELECT' && el.multiple) {
      out[name] = Array.from(el.selectedOptions).map((o) => o.value);
    } else {
      const raw = typeof el.value === 'string' ? el.value.trim() : el.value;
      if (raw === '' || raw === null || raw === undefined) {
        out[name] = null;
      } else if (el.type === 'number' || el.dataset.type === 'number') {
        const n = Number(raw);
        out[name] = Number.isFinite(n) ? n : raw; // keep invalid raw text so validation can flag it
      } else {
        out[name] = raw;
      }
    }
  }
  return out;
}

function controlFor(formEl, name) {
  const sel = `[name="${CSS.escape(name)}"]`;
  return formEl.querySelector(sel);
}

export function clearErrors(formEl) {
  for (const el of formEl.querySelectorAll('.field-error, .form-error')) el.remove();
  for (const el of formEl.querySelectorAll('[aria-invalid="true"]')) {
    el.removeAttribute('aria-invalid');
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && !id.startsWith('err-'));
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  }
  for (const el of formEl.querySelectorAll('.has-error')) el.classList.remove('has-error');
}

export function showErrors(formEl, errors = {}) {
  clearErrors(formEl);
  let firstInvalid = null;
  const orphan = [];
  for (const [name, message] of Object.entries(errors || {})) {
    if (!message) continue;
    const ctrl = controlFor(formEl, name);
    if (!ctrl) {
      orphan.push(message);
      continue;
    }
    const id = `err-${name.replace(/[^\w-]/g, '_')}`;
    const msg = h('p', { class: 'field-error', id, testid: `field-error-${name}`, role: 'alert' }, String(message));
    const wrapper = ctrl.closest('.field, fieldset');
    if (wrapper && formEl.contains(wrapper)) {
      wrapper.classList.add('has-error');
      wrapper.appendChild(msg);
    } else {
      ctrl.insertAdjacentElement('afterend', msg);
    }
    const group = formEl.querySelectorAll(`[name="${CSS.escape(name)}"]`);
    for (const c of group) {
      c.setAttribute('aria-invalid', 'true');
      const ids = (c.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      c.setAttribute('aria-describedby', [...ids, id].join(' '));
    }
    if (!firstInvalid) firstInvalid = ctrl;
  }
  if (orphan.length) {
    formEl.prepend(h('div', { class: 'form-error alert alert-danger', role: 'alert', testid: 'form-error' }, orphan.join(' ')));
  }
  if (firstInvalid && typeof firstInvalid.focus === 'function') firstInvalid.focus();
  else if (orphan.length) formEl.scrollIntoView?.({ block: 'start' });
}

function normOptions(options = []) {
  return options.map((o) => (typeof o === 'object' && o !== null ? o : { value: String(o), label: String(o) }));
}

/** Labelled form control. See UI-CONTRACT §4. */
export function field({ label, name, type = 'text', value, required, hint, options, placeholder, attrs = {}, testid } = {}) {
  const id = `f-${name}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const common = { id, name, required: !!required, placeholder, testid, 'aria-describedby': hintId, ...attrs };
  let control;
  if (type === 'checkbox') {
    control = h('input', { ...common, type: 'checkbox', checked: !!value, placeholder: undefined });
    return h('div', { class: 'field field-check' },
      h('label', { class: 'check', for: id }, control, h('span', {}, label)),
      hint ? h('p', { class: 'field-hint', id: hintId }, hint) : null);
  }
  if (type === 'textarea') {
    control = h('textarea', { rows: 3, ...common, value: value ?? '' });
  } else if (type === 'select') {
    control = h('select', common, normOptions(options).map((o) => h('option', { value: o.value }, o.label)));
    control.value = value ?? '';
  } else if (type === 'money') {
    control = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'data-type': 'money', ...common, value: value ?? '' });
  } else {
    const extra = {};
    if (type === 'number') extra.inputmode = attrs.step && String(attrs.step).includes('.') ? 'decimal' : 'numeric';
    if (type === 'tel') extra.autocomplete = 'tel';
    if (type === 'email') extra.autocomplete = 'email';
    control = h('input', { type, ...extra, ...common, value: value ?? '' });
  }
  return h('div', { class: 'field' },
    h('label', { for: id }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
    control,
    hint ? h('p', { class: 'field-hint', id: hintId }, hint) : null);
}

export function checkboxGroup({ label, name, options = [], values = [] } = {}) {
  return h('fieldset', { class: 'field checkbox-group' },
    h('legend', {}, label),
    h('div', { class: 'cluster' },
      normOptions(options).map((o) =>
        h('label', { class: 'check check-pill' },
          h('input', { type: 'checkbox', name, value: o.value, checked: values.includes(o.value), 'data-group': true }),
          h('span', {}, o.label)))));
}

export function radioGroup({ label, name, options = [], value } = {}) {
  return h('fieldset', { class: 'field radio-group' },
    h('legend', {}, label),
    h('div', { class: 'cluster' },
      normOptions(options).map((o) =>
        h('label', { class: 'check check-pill' },
          h('input', { type: 'radio', name, value: o.value, checked: String(value) === String(o.value) }),
          h('span', {}, o.label)))));
}
