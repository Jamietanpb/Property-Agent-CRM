// §7.2 scenario 10: backup — export JSON, erase all data (typed confirm), restore, reminder disappears.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { gotoApp, seed, nav } from './helpers.js';

test('export, erase and restore a backup', async ({ page }, testInfo) => {
  await gotoApp(page);
  await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, { name: 'Backup Bee', phone: '96667777' })).lead;
    const listing = await services.createListing(db, { address: '9 Backup Blvd', listingType: 'Sale', price: 700000, bedrooms: 2 });
    await services.createFollowup(db, { title: 'Send brochure', dueAt: new Date(Date.now() + 86_400_000).toISOString(), leadId: lead.id, listingId: listing.id });
  });
  await gotoApp(page, '#/');
  await expect(page.getByTestId('dash-backup-reminder')).toBeVisible();

  await nav(page, 'settings');
  await expect(page.getByTestId('last-backup')).toHaveText('Last backup: never');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('btn-export-backup').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^agent-crm-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = testInfo.outputPath('backup.json');
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(data.app).toBe('sg-agent-crm');
  expect(data.schemaVersion).toBe(1);
  expect(Object.keys(data.stores).sort()).toEqual(['activities', 'followups', 'leads', 'listings', 'settings', 'templates', 'viewings']);
  expect(data.stores.leads).toHaveLength(1);
  expect(data.stores.listings).toHaveLength(1);
  expect(data.stores.followups).toHaveLength(1);
  expect(data.stores.templates).toHaveLength(5);
  expect(data.counts.leads).toBe(1);
  await expect(page.getByTestId('last-backup')).not.toHaveText('Last backup: never');

  // The dashboard reminder is gone after the export.
  await nav(page, 'home');
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('dash-digest')).toBeVisible();
  await expect(page.getByTestId('dash-backup-reminder')).toHaveCount(0);

  // Erase all data (typed confirmation).
  await nav(page, 'settings');
  await page.getByTestId('btn-erase-all').click();
  const dlg = page.getByTestId('confirm-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByTestId('btn-confirm')).toBeDisabled();
  await dlg.getByTestId('confirm-input').fill('delete');
  await expect(dlg.getByTestId('btn-confirm')).toBeDisabled();
  await dlg.getByTestId('confirm-input').fill('DELETE');
  await dlg.getByTestId('btn-confirm').click();
  await expect(dlg).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__crm.db.count('leads'))).toBe(0);
  await nav(page, 'leads');
  await expect(page.getByTestId('lead-count')).toHaveText('0 leads');
  await expect(page.getByTestId('lead-row')).toHaveCount(0);
  await nav(page, 'listings');
  await expect(page.getByTestId('listing-row')).toHaveCount(0);

  // Restore: choose the mode first, then the file; confirm.
  await nav(page, 'settings');
  await page.getByTestId('restore-mode').selectOption('replace');
  await page.getByTestId('input-restore-backup').setInputFiles(file);
  const confirm = page.getByTestId('confirm-dialog');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('1 lead');
  await confirm.getByTestId('btn-confirm').click();
  await expect(page.getByTestId('restore-result')).toContainText('Restored 1 lead, 1 listing');

  await nav(page, 'leads');
  await expect(page.getByTestId('lead-row')).toHaveCount(1);
  await expect(page.getByTestId('lead-row')).toContainText('Backup Bee');
  await nav(page, 'listings');
  await expect(page.getByTestId('listing-row')).toHaveCount(1);
  const counts = await page.evaluate(async () => {
    const { db } = window.__crm;
    return { followups: await db.count('followups'), templates: await db.count('templates'), activities: await db.count('activities') };
  });
  expect(counts.followups).toBe(1);
  expect(counts.templates).toBe(5);
  expect(counts.activities).toBe(data.stores.activities.length);
});
