// In-app reminders (spec §3.11, §6.5). Fires only while the app is open: on launch, every 60 s,
// and when the page becomes visible. There is no push server, so nothing fires while the app is closed.
import { getDB, isLocked, refreshSettings, on } from './state.js';
import * as services from '../core/services.js';
import { computeDueReminders } from '../core/followups.js';

const ICON = 'icons/icon-192.png';
let timer = null;
let running = false;

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function permissionState() {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export async function requestPermission() {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    // Old Safari: callback form
    return new Promise((resolve) => Notification.requestPermission(resolve));
  }
}

async function show(title, { body, tag } = {}) {
  const opts = { body, tag, icon: ICON, badge: ICON, data: { url: './#/' } };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, opts);
      return true;
    }
  } catch (e) {
    console.warn('SW notification failed, falling back', e);
  }
  try {
    const n = new Notification(title, opts);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch (e) {
    console.warn('Notification failed', e);
    return false;
  }
}

/** Run one reminder check. Returns the number of notifications shown. */
export async function checkReminders(now = new Date()) {
  const db = getDB();
  if (!db || running || isLocked()) return 0; // never leak names onto the lock screen
  if (permissionState() !== 'granted') return 0;
  running = true;
  try {
    const settings = await refreshSettings();
    if (!settings?.notificationsEnabled) return 0;
    const data = await services.loadAll(db);
    const due = computeDueReminders({ ...data, settings }, now);
    if (!due.length) return 0;
    const shown = [];
    for (const r of due) {
      if (await show(r.title, { body: r.body, tag: r.tag || r.key })) shown.push(r.key);
    }
    if (shown.length) await services.markNotified(db, shown);
    return shown.length;
  } catch (e) {
    console.error('Reminder check failed', e);
    return 0;
  } finally {
    running = false;
  }
}

export function startReminderLoop() {
  if (timer) return;
  checkReminders();
  timer = setInterval(() => checkReminders(), 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkReminders();
  });
  on('unlocked', () => checkReminders());
}

export async function sendTestNotification() {
  if (permissionState() !== 'granted') return false;
  return show('Agent CRM test', { body: 'Notifications are working on this device.', tag: 'test' });
}
