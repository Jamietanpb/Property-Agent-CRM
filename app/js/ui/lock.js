// PIN lock screen (spec §3.13, §6.5). A privacy screen only: data is NOT encrypted.
import { h, icon, clear, setTitle } from './dom.js';
import { getDB, getSettingsCached, refreshSettings, setLocked, isLocked as stateLocked } from './state.js';
import { unmount, refresh } from './router.js';
import { confirmDialog } from './components/modal.js';
import { verifyPin, shouldAutoLock, lockoutRemainingMs } from '../core/auth.js';
import * as services from '../core/services.js';

const FAIL_KEY = 'crm.pinFails';
let pending = null; // Promise while the lock screen is shown
let lastActive = Date.now();
let hiddenAt = null;
let autoLockInstalled = false;

function readFails() {
  try {
    const v = JSON.parse(localStorage.getItem(FAIL_KEY) || 'null');
    if (v && Number.isFinite(v.count)) return v;
  } catch {
    /* ignore */
  }
  return { count: 0, last: 0 };
}
function writeFails(v) {
  try {
    if (v.count) localStorage.setItem(FAIL_KEY, JSON.stringify(v));
    else localStorage.removeItem(FAIL_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function isLocked() {
  return stateLocked();
}

function hasPin(settings) {
  return !!settings?.pinHash;
}

/** Show the lock screen; resolves when the correct PIN is entered. */
export function showLock() {
  if (pending) return pending;
  setLocked(true);
  unmount();
  setTitle('Locked', [], { back: false });
  const root = document.getElementById('lock-root');

  pending = new Promise((resolve) => {
    const input = h('input', {
      type: 'password', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', maxlength: '8',
      id: 'pin-input', class: 'pin-input', testid: 'pin-input', 'aria-describedby': 'lock-error', 'aria-label': 'PIN',
    });
    const error = h('p', { class: 'lock-error', id: 'lock-error', testid: 'lock-error', role: 'alert', hidden: true });
    const unlockBtn = h('button', { type: 'submit', class: 'btn btn-primary btn-block', testid: 'btn-unlock' }, 'Unlock');
    let countdown = null;

    const showError = (msg) => {
      error.textContent = msg;
      error.hidden = !msg;
    };

    const applyLockout = () => {
      clearInterval(countdown);
      const tick = () => {
        const f = readFails();
        const ms = lockoutRemainingMs(f.count, f.last, Date.now());
        if (ms > 0) {
          input.disabled = true;
          unlockBtn.disabled = true;
          showError(`Too many wrong PINs. Try again in ${Math.ceil(ms / 1000)} s.`);
        } else {
          clearInterval(countdown);
          countdown = null;
          input.disabled = false;
          unlockBtn.disabled = false;
          if (f.count >= 5) showError('');
          input.focus();
        }
      };
      tick();
      if (input.disabled) countdown = setInterval(tick, 1000);
    };

    const form = h('form', {
      class: 'lock-form',
      onSubmit: async (e) => {
        e.preventDefault();
        if (input.disabled) return;
        const pin = input.value.trim();
        if (!pin) return showError('Enter your PIN.');
        unlockBtn.disabled = true;
        let ok = false;
        try {
          const settings = (await refreshSettings()) || getSettingsCached() || {};
          ok = hasPin(settings) ? await verifyPin(pin, settings) : true;
        } catch (err) {
          console.error(err);
        }
        unlockBtn.disabled = false;
        if (ok) {
          writeFails({ count: 0, last: 0 });
          clearInterval(countdown);
          clear(root);
          lastActive = Date.now();
          hiddenAt = null;
          pending = null;
          setLocked(false);
          resolve();
          return;
        }
        const f = readFails();
        writeFails({ count: f.count + 1, last: Date.now() });
        input.value = '';
        const left = Math.max(0, 5 - (f.count + 1));
        showError(left > 0 ? `Wrong PIN. ${left} attempt${left === 1 ? '' : 's'} left before a 30 s pause.` : 'Wrong PIN.');
        applyLockout();
        if (!input.disabled) input.focus();
      },
    },
    h('label', { for: 'pin-input', class: 'lock-label' }, 'Enter your PIN'),
    input, error, unlockBtn);

    const forgot = h('button', {
      type: 'button', class: 'btn btn-ghost lock-forgot', testid: 'btn-forgot-pin',
      onClick: async () => {
        const ok = await confirmDialog({
          title: 'Erase all data?',
          message: [
            'Without the PIN the only way in is to erase everything stored in this browser: leads, listings, viewings, follow-ups, templates and settings.',
            'This cannot be undone. Restore from a JSON backup afterwards if you have one.',
          ],
          confirmLabel: 'Erase all data',
          danger: true,
          typeToConfirm: 'DELETE',
        });
        if (!ok) return;
        try {
          await services.eraseAllData(getDB());
          writeFails({ count: 0, last: 0 });
        } finally {
          location.reload();
        }
      },
    }, 'Forgot PIN?');

    clear(root);
    root.appendChild(
      h('div', { class: 'lock-screen', testid: 'lock-screen', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lock-title' },
        h('div', { class: 'lock-card' },
          h('div', { class: 'lock-icon' }, icon('lock', { size: 28 })),
          h('h2', { id: 'lock-title' }, 'Agent CRM is locked'),
          form,
          forgot,
          h('p', { class: 'small muted lock-note' }, 'The PIN hides the app on this device. It does not encrypt your data.'))),
    );
    applyLockout();
    requestAnimationFrame(() => {
      if (!input.disabled) input.focus();
    });
  });
  return pending;
}

/** Lock immediately (no-op without a PIN); re-renders the current route after unlock. */
export async function lockNow() {
  const settings = getSettingsCached() || (await refreshSettings());
  if (!hasPin(settings)) return false;
  if (stateLocked()) return true;
  showLock().then(() => refresh());
  return true;
}

function autoLockMinutes() {
  return Number(getSettingsCached()?.autoLockMinutes) || 5;
}

export function installAutoLock() {
  if (autoLockInstalled) return;
  autoLockInstalled = true;
  const touch = () => {
    if (!stateLocked()) lastActive = Date.now();
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, touch, { capture: true, passive: true });
  }
  const check = () => {
    const s = getSettingsCached();
    if (!hasPin(s) || stateLocked()) return;
    if (shouldAutoLock(lastActive, Date.now(), autoLockMinutes())) lockNow();
  };
  setInterval(check, 10_000);
  document.addEventListener('visibilitychange', () => {
    const s = getSettingsCached();
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (!hasPin(s) || stateLocked()) return;
    const awayMs = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = null;
    if (awayMs > autoLockMinutes() * 60_000) lockNow();
    else check();
  });
}
