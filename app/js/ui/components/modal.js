// Accessible modal / bottom sheet (spec §6.5, UI-CONTRACT §4).
import { h, icon } from '../dom.js';
import { toast } from './toast.js';

const stack = [];
let idSeq = 0;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(el) {
  return Array.from(el.querySelectorAll(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
}

function onKeydown(e) {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === 'Escape' && top.dismissible) {
    e.preventDefault();
    e.stopPropagation();
    top.close();
  } else if (e.key === 'Tab') {
    const items = focusables(top.dialog);
    if (!items.length) {
      e.preventDefault();
      top.dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !top.dialog.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !top.dialog.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  }
}

export function openModal({ title, body, actions = [], testid = 'modal', onClose, dismissible = true } = {}) {
  const root = document.getElementById('modal-root') || document.body;
  const opener = document.activeElement;
  const titleId = `modal-title-${++idSeq}`;
  let closed = false;

  const footer = h('div', { class: 'modal-actions' });
  const dialog = h(
    'div',
    { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', testid },
    h('div', { class: 'modal-head' },
      h('h2', { class: 'modal-title', id: titleId }, title || ''),
      dismissible
        ? h('button', { type: 'button', class: 'btn btn-icon btn-ghost modal-close', 'aria-label': 'Close', testid: 'btn-modal-close', onClick: () => close() }, icon('x'))
        : null),
    h('div', { class: 'modal-body' }, body || null),
    footer,
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, dialog);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && dismissible) backdrop.dataset.downOnBackdrop = '1';
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && dismissible && backdrop.dataset.downOnBackdrop === '1') close();
    delete backdrop.dataset.downOnBackdrop;
  });

  const entry = { dialog, backdrop, dismissible, close };

  function close() {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    backdrop.remove();
    if (!stack.length) {
      document.removeEventListener('keydown', onKeydown, true);
      document.body.classList.remove('modal-open');
    }
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    if (typeof onClose === 'function') onClose();
  }

  for (const a of actions) {
    if (!a) continue;
    const btn = h(
      'button',
      { type: 'button', class: ['btn', `btn-${a.variant || 'secondary'}`], testid: a.testid, disabled: !!a.disabled },
      a.label,
    );
    btn.addEventListener('click', async () => {
      if (!a.onClick) return close();
      btn.disabled = true;
      try {
        const res = await a.onClick({ close, el: dialog });
        if (res !== false) close();
      } catch (e) {
        console.error(e);
        toast(e?.message || 'Something went wrong', { type: 'error' });
      } finally {
        if (!closed) btn.disabled = false;
      }
    });
    footer.appendChild(btn);
  }
  if (!footer.childNodes.length) footer.remove();

  if (!stack.length) {
    document.addEventListener('keydown', onKeydown, true);
    document.body.classList.add('modal-open');
  }
  stack.push(entry);
  root.appendChild(backdrop);

  // Initial focus: first form control in the body, else the dialog itself.
  requestAnimationFrame(() => {
    if (closed) return;
    const first = dialog.querySelector('.modal-body input:not([type="hidden"]):not([disabled]), .modal-body select, .modal-body textarea');
    (first || dialog).focus({ preventScroll: true });
  });

  return { close, el: dialog };
}

export function closeAllModals() {
  while (stack.length) stack[stack.length - 1].close();
}

export function confirmDialog({
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  typeToConfirm,
} = {}) {
  return new Promise((resolve) => {
    let result = false;
    const accepted = typeToConfirm == null ? null : [].concat(typeToConfirm).map(String);
    const body = h('div', { class: 'stack' });
    if (message) {
      for (const para of [].concat(message)) body.appendChild(para instanceof Node ? para : h('p', {}, para));
    }
    let input = null;
    if (accepted) {
      const hint = accepted.length > 1 ? `Type ${accepted.map((a) => `"${a}"`).join(' or ')} to confirm.` : `Type "${accepted[0]}" to confirm.`;
      input = h('input', {
        type: 'text', id: 'confirm-input', class: 'input', testid: 'confirm-input',
        autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      });
      body.appendChild(h('div', { class: 'field' }, h('label', { for: 'confirm-input' }, hint), input));
    }
    const { el } = openModal({
      title,
      body,
      testid: 'confirm-dialog',
      onClose: () => resolve(result),
      actions: [
        { label: cancelLabel, variant: 'secondary', testid: 'btn-confirm-cancel' },
        {
          label: confirmLabel,
          variant: danger ? 'danger' : 'primary',
          testid: 'btn-confirm',
          disabled: !!accepted,
          onClick: () => {
            if (accepted && !accepted.includes(input.value.trim())) return false;
            result = true;
          },
        },
      ],
    });
    if (input) {
      const btn = el.querySelector('[data-testid="btn-confirm"]');
      const sync = () => {
        btn.disabled = !accepted.includes(input.value.trim());
      };
      input.addEventListener('input', sync);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !btn.disabled) btn.click();
      });
    }
  });
}
