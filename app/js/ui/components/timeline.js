// Activity timeline (spec §6.5).
import { h } from '../dom.js';
import { ACTIVITY_LABELS, ACTIVITY_ICONS, sortTimeline } from '../../core/activity.js';
import { formatRelative, formatDateTime } from '../../core/dates.js';

export function renderTimeline(activities = []) {
  const list = h('ol', { class: 'timeline', testid: 'timeline' });
  const items = sortTimeline(activities || []);
  if (!items.length) {
    list.appendChild(h('li', { class: 'empty timeline-empty' }, 'No activity yet.'));
    return list;
  }
  const now = new Date();
  for (const a of items) {
    let rel = '';
    let abs = '';
    try {
      rel = formatRelative(a.at, now);
      abs = formatDateTime(a.at);
    } catch {
      /* invalid date: leave blank */
    }
    list.appendChild(
      h('li', { class: 'timeline-item', dataset: { type: a.type }, testid: 'timeline-item' },
        h('span', { class: 'timeline-icon', 'aria-hidden': 'true' }, ACTIVITY_ICONS?.[a.type] || '•'),
        h('div', { class: 'timeline-body' },
          h('div', { class: 'timeline-head' },
            h('span', { class: 'timeline-label' }, ACTIVITY_LABELS?.[a.type] || a.type),
            h('time', { class: 'timeline-time', datetime: a.at, title: abs }, rel === 'today' ? abs.split(', ').pop() : rel)),
          h('p', { class: 'timeline-summary' }, a.summary || ''))),
    );
  }
  return list;
}
