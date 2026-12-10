// App entry point: boot sequence (spec §6.1), navigation shell (§6.2), routes (§6.4).
import { openDB } from '../core/db.js';
import * as services from '../core/services.js';
import * as backup from '../core/backup.js';
import * as models from '../core/models.js';
import { h, icon, clear } from './dom.js';
import { setDB, refreshSettings, getSettingsCached, setUpdateHandler } from './state.js';
import { route, start } from './router.js';
import { showLock, installAutoLock } from './lock.js';
import { startReminderLoop } from './notify.js';

document.documentElement.dataset.ready = 'false';

// ---- Routes: first match wins, literal segments ('new') before params (':id') ----
route('#/', () => import('./views/dashboard.js'));
route('#/leads', () => import('./views/leads.js'));
route('#/leads/new', () => import('./views/lead-form.js'));
route('#/leads/:id/edit', () => import('./views/lead-form.js'));
route('#/leads/:id', () => import('./views/lead-detail.js'));
route('#/listings', () => import('./views/listings.js'));
route('#/listings/new', () => import('./views/listing-form.js'));
route('#/listings/:id/edit', () => import('./views/listing-form.js'));
route('#/listings/:id', () => import('./views/listing-detail.js'));
route('#/pipeline', () => import('./views/pipeline.js'));
route('#/viewings', () => import('./views/viewings.js'));
route('#/viewings/new', () => import('./views/viewing-form.js'));
route('#/viewings/:id', () => import('./views/viewing-detail.js'));
route('#/templates', () => import('./views/templates.js'));
route('#/settings', () => import('./views/settings.js'));
route('#/more', () => import('./views/more.js'));

// ---- Navigation (spec §6.2) ----
const NAV = [
  { section: 'home', label: 'Home', href: '#/', icon: 'home', testid: 'nav-home' },
  { section: 'leads', label: 'Leads', href: '#/leads', icon: 'users', testid: 'nav-leads' },
  { section: 'listings', label: 'Listings', href: '#/listings', icon: 'building', testid: 'nav-listings' },
  { section: 'pipeline', label: 'Pipeline', href: '#/pipeline', icon: 'columns', testid: 'nav-pipeline' },
  { section: 'viewings', label: 'Viewings', href: '#/viewings', icon: 'calendar', testid: 'nav-viewings', secondary: true },
  { section: 'templates', label: 'Templates', href: '#/templates', icon: 'template', testid: 'nav-templates', secondary: true },
  { section: 'settings', label: 'Settings', href: '#/settings', icon: 'settings', testid: 'nav-settings', secondary: true },
  { section: 'more', label: 'More', href: '#/more', icon: 'more', testid: 'nav-more', more: true },
];

function buildNav() {
  const nav = document.querySelector('.nav');
  clear(nav);
  nav.appendChild(h('div', { class: 'nav-brand' },
    h('img', { src: 'icons/icon.svg', alt: '', width: 28, height: 28 }),
    h('span', {}, 'Agent CRM')));
  nav.appendChild(h('ul', { class: 'nav-list' },
    NAV.map((item) => h('li', { class: ['nav-li', item.secondary && 'nav-secondary', item.more && 'nav-more'] },
      h('a', { class: 'nav-item', href: item.href, testid: item.testid, dataset: { section: item.section } },
        icon(item.icon, { size: 22 }),
        h('span', { class: 'nav-label' }, item.label))))));
}

// ---- Service worker ----
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = () => setUpdateHandler(() => {
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      location.reload();
    });
    if (reg.waiting && hadController) offer();
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => {
        if ((sw.state === 'installed' || sw.state === 'activated') && hadController) offer();
      });
    });
  }).catch((e) => console.warn('Service worker registration failed', e));
}

function bootError(e) {
  console.error('Boot failed', e);
  const app = document.getElementById('app');
  clear(app);
  app.appendChild(h('div', { class: 'empty alert alert-danger', role: 'alert' },
    h('h2', {}, 'Agent CRM could not start'),
    h('p', {}, String(e?.message || e)),
    h('p', { class: 'small' }, 'Private browsing or blocked site storage can prevent the local database from opening.'),
    h('button', { type: 'button', class: 'btn btn-primary', onClick: () => location.reload() }, 'Reload')));
}

async function boot() {
  buildNav();
  const db = await openDB(); // 1
  setDB(db);
  await services.seedDefaults(db, { now: new Date() }); // 2
  await refreshSettings();
  try {
    navigator.storage?.persist?.(); // 3 (fire and forget)
  } catch {
    /* unsupported */
  }
  registerSW(); // 4
  if (getSettingsCached()?.pinHash) await showLock(); // 5
  installAutoLock();
  clear(document.getElementById('app'));
  await start(); // 6
  startReminderLoop(); // 7
  if (location.search.includes('e2e=1')) {
    window.__crm = { db, services, backup, models, ready: true };
  }
  document.documentElement.dataset.ready = 'true';
}

boot().catch(bootError);
