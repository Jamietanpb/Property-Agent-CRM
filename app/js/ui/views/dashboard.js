// Dashboard (spec §3.11, §6.4 `#/`): digest, today's viewings, needs outcome, follow-ups due, stale
// listings, backup reminder, plus a FAB menu (New lead / New listing / New viewing).
import { h, icon, setTitle, outcomeChip, emptyState, fmt } from '../dom.js';
import { getDB, on } from '../state.js';
import { callButton, whatsappButton } from '../contact.js';
import * as services from '../../core/services.js';
import { buildDashboard } from '../../core/followups.js';
import { section, followupRow, WRAP_ROW, WRAP_MAIN, WRAP_ACTIONS } from './lead-detail.js';
import { listingThumb } from './listings.js';

export const title = 'Today';

function viewingRow({ viewing, lead, listing }, { showDate = false, testid }) {
  const scheduled = viewing.outcome === 'Scheduled';
  return h('li', { class: 'row', testid, dataset: { id: viewing.id }, style: WRAP_ROW },
    h('div', { class: 'row-time' }, showDate ? h('div', { class: 'small' }, fmt.formatShortDate(viewing.startAt)) : null, fmt.formatTime(viewing.startAt)),
    h('div', { class: 'row-main', style: WRAP_MAIN },
      h('div', { class: 'row-title' },
        h('a', { href: `#/viewings/${viewing.id}` }, lead?.name || '(deleted lead)'),
        outcomeChip(viewing.outcome)),
      h('div', { class: 'row-sub' }, listing ? h('a', { href: `#/listings/${listing.id}` }, listing.address) : '(deleted listing)')),
    h('div', { class: 'row-actions', style: WRAP_ACTIONS },
      lead ? callButton(lead, { listingId: listing?.id || null, viewingId: viewing.id }) : null,
      lead ? whatsappButton({ lead, listing, viewing, templateName: scheduled && !showDate ? 'Viewing reminder' : undefined }) : null,
      scheduled ? h('a', { class: 'btn btn-primary btn-sm', href: `#/viewings/${viewing.id}`, testid: 'btn-record-outcome' }, 'Record outcome') : null));
}

function fab() {
  const menu = h('div', { class: 'fab-menu', id: 'fab-menu', testid: 'fab-menu', hidden: true, role: 'menu' },
    h('a', { class: 'btn', href: '#/leads/new', role: 'menuitem', testid: 'fab-new-lead' }, icon('user'), 'New lead'),
    h('a', { class: 'btn', href: '#/listings/new', role: 'menuitem', testid: 'fab-new-listing' }, icon('building'), 'New listing'),
    h('a', { class: 'btn', href: '#/viewings/new', role: 'menuitem', testid: 'fab-new-viewing' }, icon('calendar'), 'New viewing'));
  const btn = h('button', {
    type: 'button', class: 'fab', testid: 'fab', 'aria-label': 'Add new', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'fab-menu',
  }, icon('plus', { size: 26 }));
  const set = (open) => {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('a')?.focus();
  };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    set(menu.hidden);
  });
  const onDoc = (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) set(false);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      set(false);
      btn.focus();
    }
  };
  document.addEventListener('click', onDoc);
  document.addEventListener('keydown', onKey);
  return {
    nodes: [menu, btn],
    destroy: () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    },
  };
}

export async function render(root) {
  const db = getDB();
  setTitle('Today', [{ label: 'New lead', icon: 'plus', href: '#/leads/new', testid: 'btn-top-new-lead' }]);
  const content = h('div', { class: 'page stack', testid: 'dashboard' });
  const theFab = fab();
  root.replaceChildren(content, ...theFab.nodes);
  let seq = 0;

  async function draw() {
    const my = ++seq;
    const data = await services.loadAll(db);
    if (my !== seq) return;
    const now = new Date();
    const d = buildDashboard(data, now);

    const digest = h('div', { class: 'digest', testid: 'dash-digest', role: 'status' },
      icon('bell', { size: 22 }),
      h('div', {},
        h('div', { class: 'small', style: 'opacity:.85;font-weight:500' }, fmt.formatDate(now)),
        h('div', { testid: 'digest-line' }, d.digest.line)));

    const today = section({ title: "Today's viewings", testid: 'dash-today-viewings', count: d.todayViewings.length,
      actions: h('a', { class: 'btn btn-ghost btn-sm', href: '#/viewings' }, 'All viewings') },
    d.todayViewings.length
      ? h('ul', { class: 'list' }, d.todayViewings.map((x) => viewingRow(x, { testid: 'dash-viewing-row' })))
      : emptyState('No viewings today.'));

    const pending = section({ title: 'Needs outcome', testid: 'dash-pending-outcomes', count: d.pendingOutcomes.length },
      d.pendingOutcomes.length
        ? h('ul', { class: 'list' }, d.pendingOutcomes.map((x) => viewingRow(x, { showDate: true, testid: 'dash-pending-row' })))
        : emptyState('All past viewings have an outcome.'));

    const fuItems = [...d.overdue, ...d.dueToday];
    const followups = section({ title: 'Follow-ups due', testid: 'dash-followups', count: fuItems.length },
      fuItems.length
        ? h('ul', { class: 'list' }, fuItems.map(({ followup, lead, listing }) => followupRow(followup, {
          now,
          href: lead ? `#/leads/${lead.id}` : listing ? `#/listings/${listing.id}` : null,
          context: [lead?.name, listing?.address].filter(Boolean).join(' · ') || null,
          extra: lead ? [callButton(lead, { listingId: listing?.id || null }), whatsappButton({ lead, listing })] : null,
        })))
        : emptyState('No follow-ups due. Nice work.'));

    const staleDays = data.settings.staleDays ?? 14;
    const stale = section({ title: 'Stale listings', testid: 'dash-stale-listings', count: d.stale.length },
      h('p', { class: 'small muted' }, `Active listings with no activity for ${staleDays}+ days. Log a call, note or viewing to refresh them.`),
      d.stale.length
        ? h('ul', { class: 'list' }, d.stale.map(({ listing, daysSince }) => h('li', {},
          h('a', { class: 'row', href: `#/listings/${listing.id}`, testid: 'stale-row', dataset: { id: listing.id } },
            listingThumb(listing),
            h('div', { class: 'row-main' },
              h('div', { class: 'row-title' }, h('span', {}, listing.address)),
              h('div', { class: 'row-sub' }, `${fmt.formatPrice(listing)} · ${listing.status}`)),
            h('div', { class: 'row-meta' }, h('span', { class: 'badge badge-warn' }, `${daysSince}d`))))))
        : emptyState('No stale listings.'));

    const parts = [digest, today, pending, followups, stale];
    if (d.backup.due) {
      parts.push(h('section', { class: 'alert alert-warn', testid: 'dash-backup-reminder' },
        h('p', { class: 'alert-title' }, icon('download', { size: 18 }), ' Time to back up'),
        h('p', { class: 'small' }, d.backup.daysSince == null
          ? 'You have never backed up. Your data lives only in this browser and can be lost if storage is cleared.'
          : `Last backup was ${d.backup.daysSince} days ago. Your data lives only in this browser.`),
        h('div', {}, h('a', { class: 'btn btn-primary btn-sm', href: '#/settings', testid: 'btn-backup-now' }, 'Back up now'))));
    }
    content.replaceChildren(...parts);
  }

  await draw();
  const off = on('data-changed', () => draw().catch((e) => console.error(e)));
  const offS = on('settings-changed', () => draw().catch((e) => console.error(e)));
  return () => {
    seq++;
    off();
    offS();
    theFab.destroy();
  };
}
