// Toast notifications (spec §6.5). Element data-testid="toast".
import { h, icon } from '../dom.js';

const MAX = 3;

export function toast(message, { type = 'info', undo, ms = 3000 } = {}) {
  const root = document.getElementById('toast-root') || document.body;
  let timer = null;
  const el = h('div', { class: ['toast', `toast-${type}`], role: type === 'error' ? 'alert' : 'status', testid: 'toast' },
    type === 'success' ? icon('check', { size: 18 }) : type === 'error' ? icon('alert', { size: 18 }) : null,
    h('span', { class: 'toast-msg' }, String(message ?? '')));

  const remove = () => {
    clearTimeout(timer);
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 200);
  };

  if (typeof undo === 'function') {
    el.appendChild(h('button', {
      type: 'button', class: 'toast-undo', testid: 'btn-undo',
      onClick: async () => {
        remove();
        try {
          await undo();
        } catch (e) {
          console.error(e);
          toast(e?.message || 'Undo failed', { type: 'error' });
        }
      },
    }, 'Undo'));
  }
  el.appendChild(h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Dismiss', onClick: remove }, icon('x', { size: 16 })));

  root.appendChild(el);
  while (root.children.length > MAX) root.firstElementChild.remove();
  const duration = undo ? Math.max(ms, 5000) : ms;
  if (duration > 0) timer = setTimeout(remove, duration);
  return { close: remove, el };
}
