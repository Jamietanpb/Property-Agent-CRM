// Viewings list (spec §6.4): tabs Upcoming (default) / Needs outcome / Past.
import { h, fmt, setTitle, outcomeChip, emptyState } from '../dom.js';
import { getDB, on } from '../state.js';
import { setQuery } from '../router.js';
import { needsOutcome, viewingWindow } from '../../core/viewings.js';

export const title = 'Viewings';

const TABS = [
  { key: 'upcoming', label: 'Upcoming', testid: 'tab-upcoming' },
  { key: 'needs-outcome', label: 'Needs outcome', testid: 'tab-needs-outcome' },
  { key: 'past', label: 'Past', testid: 'tab-past' },
];

const startMs = (v) => new Date(v.startAt).getTime();

/** Split viewings into the three tabs. */
function partition(viewings, now) {
  const t = now.getTime();
  const upcoming = [];
  const pending = [];
  const past = [];
  for (const v of viewings) {
    if (v.outcome === 'Scheduled') {
      if (needsOutcome(v, now)) pending.push(v);
      else if (viewingWindow(v).end >= t) upcoming.push(v);
    } else {
      past.push(v);
    }
  }
  upcoming.sort((a, b) => startMs(a) - startMs(b));
  pending.sort((a, b) => startMs(b) - startMs(a));
  past.sort((a, b) => startMs(b) - startMs(a));
  return { upcoming, 'needs-outcome': pending, past };
}

export async function render(root, { query = {} } = {}) {
  const db = getDB();
  let tab = TABS.some((x) => x.key === query.tab) ? query.tab : 'upcoming';

  setTitle(title, [{ label: 'New viewing', icon: 'plus', showLabel: true, href: '#/viewings/new', testid: 'btn-new-viewing', variant: 'primary' }]);

  const tabsEl = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Viewings' });
  const panel = h('div', { role: 'tabpanel', id: 'viewings-panel', testid: 'viewings-panel' });
  root.appendChild(h('div', { class: 'page' }, tabsEl, panel));

  let data = null;

  async function load() {
    const [viewings, leads, listings] = await Promise.all([db.getAll('viewings'), db.getAll('leads'), db.getAll('listings')]);
    data = {
      viewings,
      leads: new Map(leads.map((l) => [l.id, l])),
      listings: new Map(listings.map((l) => [l.id, l])),
    };
  }

  function row(v, now) {
    const lead = data.leads.get(v.leadId);
    const listing = data.listings.get(v.listingId);
    const overdue = v.outcome === 'Scheduled' && needsOutcome(v, now);
    const today = fmt.isSameLocalDay(v.startAt, now);
    return h('li', {},
      h('a', { class: ['row', overdue && 'is-overdue'], href: '#/viewings/' + encodeURIComponent(v.id), testid: 'viewing-row', dataset: { id: v.id } },
        h('div', { class: 'row-time' },
          h('div', {}, fmt.formatTime(v.startAt)),
          h('div', { class: 'small muted', style: 'font-weight:500' }, today ? 'Today' : fmt.formatShortDate(v.startAt))),
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, h('span', {}, lead ? lead.name : '(deleted lead)')),
          h('div', { class: 'row-sub' }, listing ? listing.address : '(deleted listing)'),
          h('div', { class: 'row-sub small' }, `${fmt.formatDate(v.startAt)} · ${v.durationMin} min`)),
        h('div', { class: 'row-meta' },
          outcomeChip(v.outcome),
          overdue ? h('span', { class: 'badge badge-warn' }, 'Needs outcome') : null,
          v.feedback ? h('span', { class: 'small', title: 'Feedback rating' }, `★${v.feedback.rating}`) : null)));
  }

  function draw() {
    const now = new Date();
    const groups = partition(data.viewings, now);
    tabsEl.replaceChildren(...TABS.map((t) => h('button', {
      type: 'button', class: 'tab', role: 'tab', testid: t.testid, 'aria-selected': String(t.key === tab),
      'aria-controls': 'viewings-panel',
      onClick: () => {
        tab = t.key;
        setQuery({ tab: tab === 'upcoming' ? null : tab });
        draw();
      },
    }, t.label, ' ', h('span', { class: 'count' }, `(${groups[t.key].length})`))));

    const list = groups[tab];
    if (!list.length) {
      const msg = {
        upcoming: 'No upcoming viewings.',
        'needs-outcome': 'Nothing waiting for an outcome.',
        past: 'No past viewings yet.',
      }[tab];
      panel.replaceChildren(emptyState(msg, tab === 'upcoming'
        ? h('a', { class: 'btn btn-primary', href: '#/viewings/new' }, 'Schedule a viewing')
        : null));
      return;
    }
    panel.replaceChildren(h('ul', { class: 'list', testid: 'viewings-list' }, list.map((v) => row(v, now))));
  }

  await load();
  draw();
  const off = on('data-changed', async () => {
    await load();
    draw();
  });
  return off;
}
