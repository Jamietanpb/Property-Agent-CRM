// Shared UI state: DB handle, cached settings, a tiny event bus, lock flag, SW update flag.
import { getSettings } from '../core/db.js';

export const APP_VERSION = '1.0.0';

let db = null;
let settings = null;
let locked = false;
let swUpdate = null; // function that applies a waiting update, or null
const listeners = new Map();

export function getDB() {
  return db;
}

export function setDB(next) {
  db = next;
}

/** Last loaded settings (DEFAULT_SETTINGS merged), or null before the first refreshSettings(). */
export function getSettingsCached() {
  return settings;
}

export async function refreshSettings() {
  if (!db) return settings;
  settings = await getSettings(db);
  emit('settings-changed', settings);
  return settings;
}

export function emit(event, detail) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of [...set]) {
    try {
      fn(detail);
    } catch (e) {
      console.error(`Listener for "${event}" failed`, e);
    }
  }
}

/** Subscribe; returns an unsubscribe function. */
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

export function isLocked() {
  return locked;
}

export function setLocked(value) {
  locked = !!value;
  document.documentElement.dataset.locked = String(locked);
  emit(locked ? 'locked' : 'unlocked');
}

export function updateAvailable() {
  return !!swUpdate;
}

/** Called by app.js when a new service worker is installed and waiting/activated. */
export function setUpdateHandler(fn) {
  swUpdate = fn;
  emit('update-available');
}

export function applyUpdate() {
  if (swUpdate) swUpdate();
  else location.reload();
}
