// Hash router (spec §6.3). Views: `export async function render(root, { params, query }) -> cleanup?`
import { h, clear, setTitle, setDefaultBack, setBackImpl, qsa } from './dom.js';
import { isLocked } from './state.js';
import { closeAllModals } from './components/modal.js';

const routes = [];
let cleanup = null;
let current = null;
let renderSeq = 0;
let started = false;
let inAppNavs = 0; // hash changes since start; > 0 means history.back() stays inside the app

const MORE_SECTIONS = ['more', 'viewings', 'templates', 'settings'];

export function route(pattern, loader) {
  const path = pattern.replace(/^#/, '') || '/';
  const parts = path.split('/').filter(Boolean);
  routes.push({ pattern, parts, loader });
}

function parseQuery(str) {
  const query = {};
  if (!str) return query;
  for (const [k, v] of new URLSearchParams(str)) query[k] = v;
  return query;
}

export function parseHash(hash = location.hash) {
  let s = String(hash || '').replace(/^#/, '');
  const qi = s.indexOf('?');
  const qstr = qi >= 0 ? s.slice(qi + 1) : '';
  s = qi >= 0 ? s.slice(0, qi) : s;
  let path = '/' + s.split('/').filter(Boolean).join('/');
  try {
    path = decodeURI(path);
  } catch {
    /* keep raw */
  }
  return { path, params: {}, query: parseQuery(qstr) };
}

function match(path) {
  const segs = path.split('/').filter(Boolean);
  for (const r of routes) {
    if (r.parts.length !== segs.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segs.length; i++) {
      const p = r.parts[i];
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(segs[i]);
      else if (p !== segs[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

/** Parent hash for the automatic back button of nested routes. */
function parentOf(path) {
  const segs = path.split('/').filter(Boolean);
  if (segs.length <= 1) return false;
  return '#/' + segs.slice(0, -1).join('/');
}

function highlightNav(path) {
  const section = path.split('/').filter(Boolean)[0] || 'home';
  for (const a of qsa('.nav [data-section]')) {
    const s = a.dataset.section;
    const active = s === section || (s === 'more' && MORE_SECTIONS.includes(section));
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function runCleanup() {
  if (typeof cleanup === 'function') {
    try {
      cleanup();
    } catch (e) {
      console.error('View cleanup failed', e);
    }
  }
  cleanup = null;
}

/** Tear down the current view and empty #app (used by the lock screen too). */
export function unmount() {
  renderSeq++;
  runCleanup();
  closeAllModals();
  clear(document.getElementById('app'));
}

async function renderCurrent({ keepScroll = false } = {}) {
  if (isLocked()) return;
  const seq = ++renderSeq;
  const parsed = parseHash();
  const root = document.getElementById('app');
  const m = match(parsed.path);
  highlightNav(parsed.path);

  runCleanup();
  closeAllModals();
  const scrollY = window.scrollY;

  if (!m) {
    clear(root);
    setDefaultBack(false);
    setTitle('Not found');
    current = { ...parsed, pattern: null };
    root.appendChild(
      h('div', { class: 'empty', testid: 'not-found' },
        h('h2', {}, 'Not found'),
        h('p', {}, 'This page does not exist.'),
        h('a', { class: 'btn btn-primary', href: '#/' }, 'Go home')),
    );
    if (!keepScroll) window.scrollTo(0, 0);
    return;
  }

  let mod;
  try {
    mod = await m.route.loader();
  } catch (e) {
    console.error('Failed to load view', e);
    if (seq !== renderSeq) return;
    clear(root);
    root.appendChild(h('div', { class: 'empty alert alert-danger' }, 'Could not load this screen. ', h('a', { href: '#/' }, 'Go home')));
    return;
  }
  if (seq !== renderSeq || isLocked()) return;

  current = { ...parsed, params: m.params, pattern: m.route.pattern };
  clear(root);
  setDefaultBack(parentOf(parsed.path));
  setTitle(mod.title || 'Agent CRM');
  try {
    const result = await mod.render(root, { params: m.params, query: parsed.query });
    if (seq !== renderSeq) {
      if (typeof result === 'function') result();
      return;
    }
    cleanup = typeof result === 'function' ? result : null;
  } catch (e) {
    console.error('View render failed', e);
    if (seq !== renderSeq) return;
    clear(root);
    root.appendChild(
      h('div', { class: 'empty alert alert-danger', role: 'alert' },
        h('p', {}, 'Something went wrong showing this screen.'),
        h('p', { class: 'small muted' }, String(e?.message || e)),
        h('a', { class: 'btn', href: '#/' }, 'Go home')),
    );
  }
  if (keepScroll) window.scrollTo(0, scrollY);
  else window.scrollTo(0, 0);
}

export async function start() {
  if (!started) {
    started = true;
    window.addEventListener('hashchange', () => {
      inAppNavs++;
      renderCurrent();
    });
    setBackImpl((target) => {
      if (inAppNavs > 0 && history.length > 1) history.back();
      else navigate(typeof target === 'string' ? target : '#/', { replace: true });
    });
  }
  if (!location.hash) history.replaceState(history.state, '', '#/');
  await renderCurrent();
}

export function navigate(hash, { replace = false } = {}) {
  const target = hash.startsWith('#') ? hash : '#' + hash;
  if (replace) {
    history.replaceState(history.state, '', target);
    return renderCurrent();
  }
  if (location.hash === target) return renderCurrent();
  location.hash = target; // hashchange renders
  return Promise.resolve();
}

/** Replace the query part of the current hash without history entry or re-render. */
export function setQuery(patch) {
  const { path, query } = parseHash();
  const next = { ...query };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === null || v === undefined || v === '' || v === false) delete next[k];
    else next[k] = String(v);
  }
  const qs = new URLSearchParams(next).toString();
  history.replaceState(history.state, '', '#' + path + (qs ? '?' + qs : ''));
  if (current) current = { ...current, query: next };
}

export function refresh() {
  return renderCurrent({ keepScroll: true });
}

export function currentRoute() {
  return current;
}
