// IndexedDB wrapper (§5.15). Pure core: no window/document; the IDBFactory is injected.
import { DEFAULT_SETTINGS } from './models.js';

export const DB_NAME = 'sg-agent-crm';
export const DB_VERSION = 1;

export const STORE_NAMES = ['listings', 'leads', 'viewings', 'followups', 'activities', 'templates', 'settings'];

const idx = (...names) => names.map((name) => ({ name, keyPath: name, unique: false }));

export const SCHEMA = {
  listings: { keyPath: 'id', indexes: idx('status', 'listingType', 'updatedAt', 'lastActivityAt') },
  leads: { keyPath: 'id', indexes: idx('stage', 'intent', 'phoneNorm', 'emailNorm', 'updatedAt') },
  viewings: { keyPath: 'id', indexes: idx('leadId', 'listingId', 'startAt', 'outcome') },
  followups: { keyPath: 'id', indexes: idx('leadId', 'listingId', 'dueAt', 'status') },
  activities: { keyPath: 'id', indexes: idx('leadId', 'listingId', 'at') },
  templates: { keyPath: 'id', indexes: idx('name') },
  settings: { keyPath: 'key', indexes: [] },
};

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Transaction error'));
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function getFactory(indexedDB) {
  const factory = indexedDB || globalThis.indexedDB;
  if (!factory) throw new Error('IndexedDB is not available');
  return factory;
}

function upgrade(idb, tx, oldVersion) {
  // v0 -> v1: create every store and index from SCHEMA. Future versions add `if (oldVersion < N)` blocks.
  if (oldVersion < 1) {
    for (const store of STORE_NAMES) {
      const def = SCHEMA[store];
      const os = idb.objectStoreNames.contains(store)
        ? tx.objectStore(store)
        : idb.createObjectStore(store, { keyPath: def.keyPath });
      for (const ix of def.indexes) {
        if (!os.indexNames.contains(ix.name)) os.createIndex(ix.name, ix.keyPath, { unique: !!ix.unique });
      }
    }
  }
}

class Db {
  constructor(idb, name) {
    this.idb = idb;
    this.name = name;
    // Another tab upgrading/deleting: close so it is not blocked.
    idb.onversionchange = () => idb.close();
  }

  _store(store, mode = 'readonly') {
    const tx = this.idb.transaction(store, mode);
    return { tx, os: tx.objectStore(store) };
  }

  async get(store, key) {
    const { os } = this._store(store);
    return reqToPromise(os.get(key));
  }

  async getAll(store) {
    const { os } = this._store(store);
    return reqToPromise(os.getAll());
  }

  async getAllByIndex(store, indexName, value) {
    if (value === null || value === undefined) return [];
    const { os } = this._store(store);
    return reqToPromise(os.index(indexName).getAll(value));
  }

  async put(store, record) {
    const { tx, os } = this._store(store, 'readwrite');
    os.put(record);
    await txDone(tx);
    return record;
  }

  async delete(store, key) {
    const { tx, os } = this._store(store, 'readwrite');
    os.delete(key);
    await txDone(tx);
  }

  async clear(store) {
    const { tx, os } = this._store(store, 'readwrite');
    os.clear();
    await txDone(tx);
  }

  async count(store) {
    const { os } = this._store(store);
    return reqToPromise(os.count());
  }

  /**
   * Runs every op in ONE readwrite transaction across all stores involved.
   * Any error (invalid op, unknown store, bad key, failed request) aborts the whole transaction.
   */
  async batch(ops) {
    if (!Array.isArray(ops)) throw new TypeError('batch(ops): ops must be an array');
    if (ops.length === 0) return;
    for (const op of ops) {
      if (!op || !['put', 'delete', 'clear'].includes(op.type) || typeof op.store !== 'string') {
        throw new TypeError(`batch: invalid op ${JSON.stringify(op)}`);
      }
    }
    const stores = [...new Set(ops.map((o) => o.store))];
    const tx = this.idb.transaction(stores, 'readwrite'); // throws NotFoundError for unknown stores
    const done = txDone(tx);
    try {
      for (const op of ops) {
        const os = tx.objectStore(op.store);
        if (op.type === 'put') os.put(op.value);
        else if (op.type === 'delete') os.delete(op.key);
        else os.clear();
      }
    } catch (err) {
      try { tx.abort(); } catch { /* already finished */ }
      done.catch(() => {});
      throw err;
    }
    await done;
  }

  close() {
    this.idb.close();
  }
}

export function openDB({ name = DB_NAME, indexedDB = globalThis.indexedDB } = {}) {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = getFactory(indexedDB).open(name, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = (e) => upgrade(req.result, req.transaction, e.oldVersion);
    req.onsuccess = () => resolve(new Db(req.result, name));
    req.onerror = () => reject(req.error);
    req.onblocked = () => { /* waits for other connections to close */ };
  });
}

export function deleteDatabase({ name = DB_NAME, indexedDB = globalThis.indexedDB } = {}) {
  return new Promise((resolve, reject) => {
    const req = getFactory(indexedDB).deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// ---- settings helpers ----

export async function getSettings(db) {
  const records = await db.getAll('settings');
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of records) out[r.key] = r.value;
  return out;
}

export async function setSettings(db, patch = {}) {
  const ops = Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ type: 'put', store: 'settings', value: { key, value } }));
  await db.batch(ops);
  return getSettings(db);
}
