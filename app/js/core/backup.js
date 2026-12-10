// JSON backup / restore of every store (§3.12, §5.17).
import { DB_VERSION, STORE_NAMES, SCHEMA, getSettings, setSettings } from './db.js';
import { toISO, localDateKey } from './dates.js';
import { ValidationError } from './models.js';

export const BACKUP_APP_ID = 'sg-agent-crm';

// Settings keys a restore must never overwrite (§3.12).
const PRESERVED_SETTINGS = ['pinHash', 'pinSalt', 'pinIterations', 'notifiedKeys'];

export async function exportBackup(db, { now = new Date() } = {}) {
  const exportedAt = toISO(now);
  const lists = await Promise.all(STORE_NAMES.map((s) => db.getAll(s)));
  const stores = {};
  const counts = {};
  STORE_NAMES.forEach((s, i) => {
    stores[s] = lists[i];
    counts[s] = lists[i].length;
  });
  const backup = { app: BACKUP_APP_ID, schemaVersion: DB_VERSION, exportedAt, counts, stores };
  // Set after reading, so it is not reflected inside the exported settings.
  await setSettings(db, { lastBackupAt: exportedAt });
  return backup;
}

export function backupFilename(now = new Date()) {
  return `agent-crm-backup-${localDateKey(now)}.json`;
}

export function validateBackup(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['Backup is not a JSON object'] };
  }
  if (obj.app !== BACKUP_APP_ID) errors.push(`Not an Agent CRM backup (app id ${JSON.stringify(obj.app ?? null)})`);
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) errors.push('Missing or invalid schemaVersion');
  else if (v > DB_VERSION) errors.push(`Backup schemaVersion ${v} is newer than this app (${DB_VERSION})`);
  if (!obj.stores || typeof obj.stores !== 'object' || Array.isArray(obj.stores)) {
    errors.push('Missing stores');
    return { ok: false, errors };
  }
  // SPEC-GAP: a missing store is treated as empty; unknown stores are ignored.
  for (const store of STORE_NAMES) {
    if (!(store in obj.stores)) continue;
    const records = obj.stores[store];
    if (!Array.isArray(records)) {
      errors.push(`Store "${store}" is not an array`);
      continue;
    }
    const keyPath = SCHEMA[store].keyPath;
    const bad = records.findIndex(
      (r) => !r || typeof r !== 'object' || typeof r[keyPath] !== 'string' || r[keyPath] === '',
    );
    if (bad !== -1) errors.push(`Store "${store}" record ${bad + 1} has no ${keyPath}`);
  }
  return { ok: errors.length === 0, errors };
}

export async function importBackup(db, obj, { mode = 'replace' } = {}) {
  if (mode !== 'replace' && mode !== 'merge') {
    throw new ValidationError({ mode: 'Mode must be replace or merge' });
  }
  const check = validateBackup(obj);
  if (!check.ok) throw new ValidationError({ backup: check.errors.join('; ') }, check.errors.join('; '));

  const current = await getSettings(db);
  const ops = [];
  if (mode === 'replace') {
    for (const store of STORE_NAMES) ops.push({ type: 'clear', store });
  }
  const counts = {};
  for (const store of STORE_NAMES) {
    const records = obj.stores[store] || [];
    let n = 0;
    for (const rec of records) {
      if (store === 'settings' && PRESERVED_SETTINGS.includes(rec.key)) continue;
      ops.push({ type: 'put', store, value: rec });
      n++;
    }
    counts[store] = n;
  }
  // Re-assert the device's own PIN + notification state (needed after a replace-mode clear).
  for (const key of PRESERVED_SETTINGS) {
    ops.push({ type: 'put', store: 'settings', value: { key, value: current[key] } });
  }
  await db.batch(ops);
  return { counts };
}
