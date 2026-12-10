// §7.2 scenario 9: CSV — import leads (quoted comma, in-file duplicate, bad row) and export.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { gotoApp, nav } from './helpers.js';

const CSV = [
  'name,phone,email,intent,temperature,remarks',
  'Alice Tan,91234567,alice@example.com,buy,hot,"Likes high floor, near MRT"',
  'Bob Lim,92345678,,Rent,Cold,',
  'Alice Again,+65 9123 4567,,Buy,Warm,same phone as Alice',
  ',93456789,,Buy,Warm,no name so this row is an error',
  '',
].join('\r\n');

test('import a leads CSV and export it again', async ({ page }) => {
  await gotoApp(page);
  await nav(page, 'settings');
  await expect(page.getByTestId('settings-csv')).toBeVisible();

  await page.getByTestId('input-import-leads-csv').setInputFiles({
    name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8'),
  });
  const result = page.getByTestId('import-result');
  await expect(result.getByTestId('import-summary')).toContainText('2 imported, 1 skipped, 1 error');
  await expect(result.getByTestId('import-skipped')).toHaveCount(1);
  await expect(result.getByTestId('import-skipped')).toContainText('Duplicate of Alice Tan');
  await expect(result.getByTestId('import-error')).toHaveCount(1);

  const leads = await page.evaluate(() => window.__crm.db.getAll('leads'));
  expect(leads.map((l) => l.name).sort()).toEqual(['Alice Tan', 'Bob Lim']);
  const alice = leads.find((l) => l.name === 'Alice Tan');
  expect(alice.remarks).toBe('Likes high floor, near MRT');
  expect(alice.phoneNorm).toBe('+6591234567');
  expect(alice.intent).toBe('Buy');
  expect(alice.temperature).toBe('Hot');

  // The leads list shows them.
  await nav(page, 'leads');
  await expect(page.getByTestId('lead-row')).toHaveCount(2);

  // Export.
  await nav(page, 'settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('btn-export-leads-csv').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = fs.readFileSync(await download.path(), 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  expect(lines).toHaveLength(3);
  expect(lines[0].startsWith('name,phone,email,source,intent')).toBe(true);
  expect(text).toContain('"Likes high floor, near MRT"');
  expect(text).toContain('Bob Lim');
});
