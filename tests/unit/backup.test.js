import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { exportBackup, backupFilename, validateBackup, importBackup, BACKUP_APP_ID } from '../../app/js/core/backup.js';
import * as svc from '../../app/js/core/services.js';
import { getSettings, setSettings, STORE_NAMES } from '../../app/js/core/db.js';
import { verifyPin } from '../../app/js/core/auth.js';
import { ValidationError } from '../../app/js/core/models.js';
import { freshDB, sg, NOW } from './helpers.js';

let db;
const extra = [];
beforeEach(async () => { db = await freshDB(); });
afterEach(() => { db?.close(); while (extra.length) extra.pop().close(); });
const another = async () => { const d = await freshDB(); extra.push(d); return d; };

async function populate(d) {
  await svc.seedDefaults(d, { now: NOW });
  const l = await svc.createListing(d, { address: '1 Orchard Rd', listingType: 'Sale', price: 1000000, bedrooms: 3 }, { now: NOW });
  const { lead } = await svc.createLead(d, { name: 'Alice', phone: '91234567' }, { now: NOW });
  const { viewing } = await svc.scheduleViewing(d, { leadId: lead.id, listingId: l.id, startAt: sg(2026, 12, 14, 15).toISOString() }, { now: NOW });
  await svc.createFollowup(d, { title: 'Call', dueAt: sg(2026, 12, 11, 9).toISOString(), leadId: lead.id }, { now: NOW });
  await setSettings(d, { agentName: 'Jane', staleDays: 21 });
  return { l, lead, viewing };
}

const sortById = (xs) => [...xs].sort((a, b) => String(a.id ?? a.key).localeCompare(String(b.id ?? b.key)));

describe('exportBackup', () => {
  it('includes all stores and counts and sets lastBackupAt (not inside the export)', async () => {
    await populate(db);
    const b = await exportBackup(db, { now: NOW });
    expect(b.app).toBe(BACKUP_APP_ID);
    expect(b.app).toBe('sg-agent-crm');
    expect(b.schemaVersion).toBe(1);
    expect(b.exportedAt).toBe(NOW.toISOString());
    expect(Object.keys(b.stores).sort()).toEqual([...STORE_NAMES].sort());
    for (const s of STORE_NAMES) expect(b.counts[s], s).toBe(b.stores[s].length);
    expect(b.counts).toMatchObject({ listings: 1, leads: 1, viewings: 1, followups: 1, templates: 5 });
    expect(b.counts.activities).toBeGreaterThanOrEqual(4);
    expect(b.stores.settings.find((r) => r.key === 'lastBackupAt')).toBeUndefined();
    expect((await getSettings(db)).lastBackupAt).toBe(NOW.toISOString());
    expect(JSON.parse(JSON.stringify(b))).toEqual(b); // JSON-safe
  });

  it('backupFilename uses the local date', () => {
    expect(backupFilename(sg(2026, 12, 10, 9))).toBe('agent-crm-backup-2026-12-10.json');
    expect(backupFilename(sg(2026, 12, 11, 0, 30))).toBe('agent-crm-backup-2026-12-11.json'); // still 10 Dec in UTC
  });
});

describe('validateBackup', () => {
  const good = () => ({ app: 'sg-agent-crm', schemaVersion: 1, exportedAt: NOW.toISOString(), counts: {}, stores: Object.fromEntries(STORE_NAMES.map((s) => [s, []])) });

  it('accepts a valid backup', () => {
    expect(validateBackup(good())).toEqual({ ok: true, errors: [] });
  });
  it('rejects a wrong app id', () => {
    const r = validateBackup({ ...good(), app: 'other-app' });
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });
  it('rejects a non-array store', () => {
    const b = good();
    b.stores.leads = { a: 1 };
    expect(validateBackup(b).ok).toBe(false);
  });
  it('rejects a future schemaVersion', () => {
    expect(validateBackup({ ...good(), schemaVersion: 2 }).ok).toBe(false);
  });
  it('rejects records without id / key, and non-objects', () => {
    const b = good();
    b.stores.leads = [{ name: 'x' }];
    expect(validateBackup(b).ok).toBe(false);
    const c = good();
    c.stores.settings = [{ value: 1 }];
    expect(validateBackup(c).ok).toBe(false);
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup([]).ok).toBe(false);
    expect(validateBackup({ app: 'sg-agent-crm', schemaVersion: 1 }).ok).toBe(false);
  });
});

describe('importBackup', () => {
  it('rejects invalid backups without touching data', async () => {
    await populate(db);
    const before = await db.count('leads');
    await expect(importBackup(db, { app: 'nope', schemaVersion: 1, stores: {} })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.count('leads')).toBe(before);
  });

  it('replace clears existing records first', async () => {
    const src = await another();
    await populate(src);
    const backup = await exportBackup(src, { now: NOW });

    const { lead: local } = await svc.createLead(db, { name: 'Local Only' }, { now: NOW });
    const r = await importBackup(db, backup); // default replace
    expect(r.counts.leads).toBe(1);
    expect(await db.get('leads', local.id)).toBeUndefined();
    expect((await db.getAll('leads')).map((x) => x.name)).toEqual(['Alice']);
    expect(await db.count('templates')).toBe(5);
  });

  it('merge upserts by id', async () => {
    const src = await another();
    const { lead: srcLead } = await populate(src);
    const backup = await exportBackup(src, { now: NOW });

    const { lead: local } = await svc.createLead(db, { name: 'Local Only' }, { now: NOW });
    await db.put('leads', { ...srcLead, name: 'Stale local copy' });
    await importBackup(db, backup, { mode: 'merge' });
    const leads = await db.getAll('leads');
    expect(leads).toHaveLength(2);
    expect((await db.get('leads', local.id)).name).toBe('Local Only');
    expect((await db.get('leads', srcLead.id)).name).toBe('Alice');
  });

  it('PIN settings and notifiedKeys are preserved on restore (both modes)', async () => {
    const src = await another();
    await populate(src);
    await svc.setPin(src, '1111', {});
    await svc.markNotified(src, ['src-key']);
    const backup = await exportBackup(src, { now: NOW });
    expect(backup.stores.settings.some((r) => r.key === 'pinHash')).toBe(true);

    for (const mode of ['replace', 'merge']) {
      const d = await another();
      await svc.setPin(d, '2222', {});
      await svc.markNotified(d, ['local-key']);
      const pinBefore = (await getSettings(d)).pinHash;
      await importBackup(d, backup, { mode });
      const s = await getSettings(d);
      expect(s.pinHash, mode).toBe(pinBefore);
      expect(await verifyPin('2222', s), mode).toBe(true);
      expect(await verifyPin('1111', s), mode).toBe(false);
      expect(s.notifiedKeys, mode).toEqual(['local-key']);
      expect(s.agentName, mode).toBe('Jane'); // other settings restored
      expect(s.staleDays, mode).toBe(21);
    }
  });

  it('restoring into a device without a PIN keeps it PIN-less', async () => {
    const src = await another();
    await populate(src);
    await svc.setPin(src, '1111', {});
    const backup = await exportBackup(src, { now: NOW });
    await importBackup(db, backup);
    expect((await getSettings(db)).pinHash).toBeNull();
  });

  it('is a single batch', async () => {
    const src = await another();
    await populate(src);
    const backup = await exportBackup(src, { now: NOW });
    const orig = db.batch.bind(db);
    let calls = 0;
    db.batch = (ops) => { calls++; return orig(ops); };
    await importBackup(db, backup);
    db.batch = orig;
    expect(calls).toBe(1);
  });

  it('full round trip into a fresh DB gives equal data', async () => {
    await populate(db);
    await svc.logInteraction(db, { type: 'note', leadId: (await db.getAll('leads'))[0].id, summary: 'x' }, { now: sg(2026, 12, 10, 13) });
    const backup = JSON.parse(JSON.stringify(await exportBackup(db, { now: NOW })));
    const fresh = await another();
    const r = await importBackup(fresh, backup);
    for (const s of STORE_NAMES.filter((x) => x !== 'settings')) {
      expect(sortById(await fresh.getAll(s)), s).toEqual(sortById(await db.getAll(s)));
      expect(r.counts[s], s).toBe(backup.counts[s]);
    }
    const a = await getSettings(db);
    const b = await getSettings(fresh);
    const { lastBackupAt: _x, ...restA } = a; // source got lastBackupAt after export
    const { lastBackupAt: _y, ...restB } = b;
    expect(restB).toEqual(restA);
    // and a second export of the restored DB matches the first
    const again = await exportBackup(fresh, { now: NOW });
    for (const s of STORE_NAMES.filter((x) => x !== 'settings')) expect(sortById(again.stores[s])).toEqual(sortById(backup.stores[s]));
  });

  it('rejects an unknown mode', async () => {
    const b = { app: 'sg-agent-crm', schemaVersion: 1, stores: {} };
    await expect(importBackup(db, b, { mode: 'append' })).rejects.toBeInstanceOf(ValidationError);
  });
});
