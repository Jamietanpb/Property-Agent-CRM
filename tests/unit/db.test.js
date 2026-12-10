import { describe, it, expect, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDB, deleteDatabase, getSettings, setSettings, DB_NAME, DB_VERSION, STORE_NAMES, SCHEMA } from '../../app/js/core/db.js';
import { DEFAULT_SETTINGS, uid } from '../../app/js/core/models.js';
import { freshDB } from './helpers.js';

let db;
afterEach(() => { db?.close(); db = null; });

describe('db', () => {
  it('constants', () => {
    expect(DB_NAME).toBe('sg-agent-crm');
    expect(DB_VERSION).toBe(1);
    expect(STORE_NAMES).toEqual(['listings', 'leads', 'viewings', 'followups', 'activities', 'templates', 'settings']);
  });

  it('openDB creates all stores and indexes', async () => {
    db = await freshDB();
    expect(db.name).toMatch(/^test-/);
    expect([...db.idb.objectStoreNames].sort()).toEqual([...STORE_NAMES].sort());
    const expected = {
      listings: ['status', 'listingType', 'updatedAt', 'lastActivityAt'],
      leads: ['stage', 'intent', 'phoneNorm', 'emailNorm', 'updatedAt'],
      viewings: ['leadId', 'listingId', 'startAt', 'outcome'],
      followups: ['leadId', 'listingId', 'dueAt', 'status'],
      activities: ['leadId', 'listingId', 'at'],
      templates: ['name'],
      settings: [],
    };
    const tx = db.idb.transaction(STORE_NAMES, 'readonly');
    for (const s of STORE_NAMES) {
      const os = tx.objectStore(s);
      expect(os.keyPath, s).toBe(SCHEMA[s].keyPath);
      expect([...os.indexNames].sort(), s).toEqual([...expected[s]].sort());
    }
    expect(SCHEMA.settings.keyPath).toBe('key');
  });

  it('put/get/getAll/getAllByIndex/delete/count/clear', async () => {
    db = await freshDB();
    const a = { id: 'a', stage: 'New', phoneNorm: '+6591234567' };
    const b = { id: 'b', stage: 'Won', phoneNorm: null };
    const c = { id: 'c', stage: 'New' };
    expect(await db.put('leads', a)).toBe(a);
    await db.put('leads', b);
    await db.put('leads', c);
    expect(await db.get('leads', 'a')).toEqual(a);
    expect(await db.get('leads', 'zzz')).toBeUndefined();
    expect((await db.getAll('leads')).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect((await db.getAllByIndex('leads', 'stage', 'New')).map((x) => x.id).sort()).toEqual(['a', 'c']);
    expect(await db.getAllByIndex('leads', 'phoneNorm', null)).toEqual([]);
    expect(await db.count('leads')).toBe(3);
    await db.put('leads', { ...a, stage: 'Won' }); // upsert
    expect(await db.count('leads')).toBe(3);
    expect((await db.getAllByIndex('leads', 'stage', 'Won')).length).toBe(2);
    await db.delete('leads', 'a');
    expect(await db.get('leads', 'a')).toBeUndefined();
    expect(await db.count('leads')).toBe(2);
    await db.clear('leads');
    expect(await db.count('leads')).toBe(0);
  });

  it('batch writes across stores in one go', async () => {
    db = await freshDB();
    await db.put('leads', { id: 'old' });
    await db.batch([
      { type: 'put', store: 'leads', value: { id: 'L1' } },
      { type: 'put', store: 'activities', value: { id: 'A1', leadId: 'L1', at: 'x' } },
      { type: 'delete', store: 'leads', key: 'old' },
    ]);
    expect((await db.getAll('leads')).map((x) => x.id)).toEqual(['L1']);
    expect(await db.count('activities')).toBe(1);
    await db.batch([{ type: 'clear', store: 'activities' }]);
    expect(await db.count('activities')).toBe(0);
    await expect(db.batch([])).resolves.toBeUndefined();
  });

  it('batch atomicity: an invalid op rolls back an earlier put', async () => {
    db = await freshDB();
    await db.put('leads', { id: 'keep' });
    // record without the keyPath -> DataError
    await expect(db.batch([
      { type: 'put', store: 'leads', value: { id: 'new1' } },
      { type: 'delete', store: 'leads', key: 'keep' },
      { type: 'put', store: 'listings', value: { noId: true } },
    ])).rejects.toBeTruthy();
    expect(await db.get('leads', 'new1')).toBeUndefined();
    expect(await db.get('leads', 'keep')).toEqual({ id: 'keep' });
    expect(await db.count('listings')).toBe(0);
  });

  it('batch rejects unknown op type / unknown store without writing', async () => {
    db = await freshDB();
    await expect(db.batch([{ type: 'put', store: 'leads', value: { id: 'x' } }, { type: 'upsert', store: 'leads', value: {} }])).rejects.toBeTruthy();
    await expect(db.batch([{ type: 'put', store: 'leads', value: { id: 'y' } }, { type: 'put', store: 'nope', value: { id: 'z' } }])).rejects.toBeTruthy();
    expect(await db.count('leads')).toBe(0);
  });

  it('getSettings merges defaults; setSettings writes and returns merged', async () => {
    db = await freshDB();
    expect(await getSettings(db)).toEqual(DEFAULT_SETTINGS);
    const merged = await setSettings(db, { agentName: 'Jane', staleDays: 21 });
    expect(merged).toEqual({ ...DEFAULT_SETTINGS, agentName: 'Jane', staleDays: 21 });
    expect(await db.get('settings', 'agentName')).toEqual({ key: 'agentName', value: 'Jane' });
    const s = await getSettings(db);
    expect(s.staleDays).toBe(21);
    expect(s.matchTolerancePct).toBe(10);
    // defaults are not shared/mutated
    s.notifiedKeys.push('x');
    expect(DEFAULT_SETTINGS.notifiedKeys).toEqual([]);
  });

  it('persists across reopen and deleteDatabase removes it', async () => {
    const indexedDB = new IDBFactory();
    const name = 'test-' + uid();
    const d1 = await openDB({ name, indexedDB });
    await d1.put('templates', { id: 't', name: 'x' });
    d1.close();
    const d2 = await openDB({ name, indexedDB });
    expect(await d2.get('templates', 't')).toEqual({ id: 't', name: 'x' });
    d2.close();
    await deleteDatabase({ name, indexedDB });
    const d3 = await openDB({ name, indexedDB });
    expect(await d3.count('templates')).toBe(0);
    d3.close();
  });
});
