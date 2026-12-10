// More screen (spec §6.4): phone-only entry point for the secondary sections.
import { h, icon } from '../dom.js';

export const title = 'More';

const ITEMS = [
  { href: '#/viewings', label: 'Viewings', icon: 'calendar', testid: 'more-viewings', hint: 'Upcoming, needs outcome, past' },
  { href: '#/templates', label: 'Templates', icon: 'template', testid: 'more-templates', hint: 'WhatsApp message templates' },
  { href: '#/settings', label: 'Settings', icon: 'settings', testid: 'more-settings', hint: 'Profile, PIN, backup, CSV' },
];

export async function render(root) {
  root.appendChild(
    h('div', { class: 'page' },
      h('ul', { class: 'menu-list', testid: 'more-list' },
        ITEMS.map((it) =>
          h('li', {},
            h('a', { href: it.href, testid: it.testid },
              icon(it.icon, { size: 22 }),
              h('span', { class: 'stack', style: 'gap:2px' },
                h('span', {}, it.label),
                h('span', { class: 'small muted', style: 'font-weight:400' }, it.hint)),
              icon('chevron-right'))))),
    ),
  );
}
