// DOM helpers. Everything is built with createElement/textContent: no innerHTML with data, ever.
import * as dates from '../core/dates.js';
import * as format from '../core/format.js';
import * as phone from '../core/phone.js';

/** Every export of core/dates.js, core/format.js and core/phone.js. */
export const fmt = Object.freeze({ ...dates, ...format, ...phone });

const PROP_ATTRS = new Set(['value', 'checked', 'selected', 'disabled', 'indeterminate', 'multiple', 'defaultValue']);
const SVG_NS = 'http://www.w3.org/2000/svg';

function appendChildren(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false || c === true) continue;
    if (Array.isArray(c)) appendChildren(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

/**
 * h('button', { class: 'btn', onClick: fn, testid: 'btn-save', disabled: false }, 'Save')
 * See docs/UI-CONTRACT.md §3.
 */
export function h(tag, attrs, ...children) {
  if (attrs instanceof Node || Array.isArray(attrs) || typeof attrs !== 'object' || attrs === null) {
    if (attrs !== null && attrs !== undefined) children.unshift(attrs);
    attrs = {};
  }
  const el = document.createElement(tag);
  const props = [];
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null) continue;
    if (key === 'class' || key === 'className') {
      const cls = Array.isArray(val) ? val.filter(Boolean).join(' ') : val;
      if (cls) el.className = cls;
    } else if (key === 'dataset') {
      for (const [k, v] of Object.entries(val)) if (v !== undefined && v !== null) el.dataset[k] = String(v);
    } else if (key === 'testid') {
      el.setAttribute('data-testid', val);
    } else if (key === 'style') {
      if (typeof val === 'string') el.setAttribute('style', val);
      else for (const [k, v] of Object.entries(val)) {
        if (k.startsWith('--')) el.style.setProperty(k, v);
        else el.style[k] = v;
      }
    } else if (/^on[A-Z]/.test(key) && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (PROP_ATTRS.has(key)) {
      props.push([key, val]);
    } else if (val === true) {
      el.setAttribute(key, '');
    } else if (val === false) {
      // omitted
    } else {
      el.setAttribute(key, String(val));
    }
  }
  appendChildren(el, children);
  for (const [k, v] of props) {
    if (k === 'value' && el.tagName === 'SELECT' && el.multiple && Array.isArray(v)) {
      for (const o of el.options) o.selected = v.includes(o.value);
    } else {
      el[k] = k === 'value' ? String(v) : v;
    }
  }
  return el;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function clear(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function slug(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function debounce(fn, ms = 200) {
  let t = null;
  const d = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function downloadFile(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: 'display:none' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------- Icons (inline SVG, static shapes only) ----------
const ICONS = {
  home: [['path', { d: 'M3 10.5 12 3l9 7.5' }], ['path', { d: 'M5 9.5V21h5v-6h4v6h5V9.5' }]],
  users: [['circle', { cx: 9, cy: 8, r: 4 }], ['path', { d: 'M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1' }], ['path', { d: 'M16 3.5a4 4 0 0 1 0 8' }], ['path', { d: 'M22 21v-1a6 6 0 0 0-4-5.6' }]],
  user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21v-1a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7v1' }]],
  building: [['rect', { x: 4, y: 3, width: 16, height: 18, rx: 1.5 }], ['path', { d: 'M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01' }], ['path', { d: 'M10 21v-3h4v3' }]],
  columns: [['rect', { x: 3, y: 4, width: 5, height: 16, rx: 1 }], ['rect', { x: 10, y: 4, width: 5, height: 11, rx: 1 }], ['rect', { x: 17, y: 4, width: 4, height: 7, rx: 1 }]],
  calendar: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M16 3v4M8 3v4M3 10h18' }]],
  template: [['path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }], ['path', { d: 'M8 8h8M8 12h5' }]],
  settings: [['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' }]],
  more: [['circle', { cx: 5, cy: 12, r: 1.6, fill: 'currentColor' }], ['circle', { cx: 12, cy: 12, r: 1.6, fill: 'currentColor' }], ['circle', { cx: 19, cy: 12, r: 1.6, fill: 'currentColor' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  phone: [['path', { d: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z' }]],
  whatsapp: [['path', { d: 'M20.5 11.6a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.4-4.4a8.5 8.5 0 1 1 15.6-4.5z' }], ['path', { d: 'M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.5-2-1-1 .8a4.6 4.6 0 0 1-2.3-2.3l.8-1-1-2z' }]],
  edit: [['path', { d: 'M12 20h9' }], ['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' }]],
  trash: [['path', { d: 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }], ['path', { d: 'M10 11v6M14 11v6' }]],
  x: [['path', { d: 'M18 6 6 18M6 6l12 12' }]],
  check: [['path', { d: 'm5 12 5 5L20 7' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
  search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-3.5-3.5' }]],
  note: [['path', { d: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }], ['path', { d: 'M14 3v6h6M8 13h8M8 17h5' }]],
  star: [['path', { d: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z' }]],
  alert: [['path', { d: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' }], ['path', { d: 'M12 9v4M12 17h.01' }]],
  'chevron-right': [['path', { d: 'm9 18 6-6-6-6' }]],
  'chevron-left': [['path', { d: 'm15 18-6-6 6-6' }]],
  back: [['path', { d: 'M19 12H5M12 19l-7-7 7-7' }]],
  lock: [['rect', { x: 4, y: 11, width: 16, height: 10, rx: 2 }], ['path', { d: 'M8 11V7a4 4 0 0 1 8 0v4' }]],
  camera: [['path', { d: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z' }], ['circle', { cx: 12, cy: 13, r: 4 }]],
  filter: [['path', { d: 'M22 3H2l8 9.5V19l4 2v-8.5z' }]],
  upload: [['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12' }]],
  download: [['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3' }]],
  bell: [['path', { d: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9' }], ['path', { d: 'M13.7 21a2 2 0 0 1-3.4 0' }]],
};

export function icon(name, { size = 20, label } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `icon icon-${name}`);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  for (const [tag, attrs] of ICONS[name] || ICONS.more) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.appendChild(el);
  }
  return svg;
}

// ---------- Chips ----------
export function chip(text, kind) {
  return h('span', { class: ['chip', kind && `chip--${kind}`, `chip--${slug(text)}`] }, text ?? '—');
}
export const stageChip = (stage) => chip(stage, 'stage');
export const statusChip = (status) => chip(status, 'status');
export const tempChip = (t) => chip(t, 'temp');
export const outcomeChip = (o) => chip(o, 'outcome');

export function emptyState(message, action) {
  return h('div', { class: 'empty' }, h('p', {}, message), action || null);
}

// ---------- Topbar ----------
let defaultBack = false;
let backImpl = (target) => {
  location.hash = target;
};

/** Router hooks: default back target for the current route, and how to go back. */
export function setDefaultBack(target) {
  defaultBack = target || false;
}
export function setBackImpl(fn) {
  backImpl = fn;
}

export function setTitle(title, actions = [], { back } = {}) {
  const text = title || 'Agent CRM';
  const titleEl = document.getElementById('page-title');
  if (titleEl) titleEl.textContent = text;
  document.title = text === 'Agent CRM' ? text : `${text} · Agent CRM`;

  const target = back === undefined ? defaultBack : back;
  const backBtn = document.querySelector('.topbar-back');
  if (backBtn) {
    clear(backBtn);
    backBtn.appendChild(icon('back'));
    backBtn.hidden = !target;
    backBtn.onclick = target ? () => backImpl(target) : null;
  }

  const box = document.querySelector('.topbar-actions');
  if (!box) return;
  clear(box);
  for (const a of actions || []) {
    if (!a) continue;
    if (a instanceof Node) {
      box.appendChild(a);
      continue;
    }
    const content = [a.icon ? icon(a.icon) : null, a.icon && !a.showLabel ? h('span', { class: 'sr-only' }, a.label) : a.label];
    const cls = ['btn', a.icon && !a.showLabel ? 'btn-icon' : 'btn-sm', `btn-${a.variant || 'ghost'}`];
    const el = a.href
      ? h('a', { class: cls, href: a.href, testid: a.testid, title: a.label }, content)
      : h('button', { type: 'button', class: cls, testid: a.testid, title: a.label, onClick: a.onClick }, content);
    box.appendChild(el);
  }
}
