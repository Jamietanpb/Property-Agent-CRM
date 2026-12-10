// §7.2 scenario 2: listings — create via form, search, filter, edit price, status + history, Sold vs Rent.
import { test, expect } from '@playwright/test';
import { gotoApp, nav, createListing } from './helpers.js';

test('create, search, filter, edit and change status of a listing', async ({ page }) => {
  await gotoApp(page);
  await nav(page, 'listings');
  await page.getByTestId('btn-new-listing').click();

  const form = page.getByTestId('listing-form');
  await expect(form).toBeVisible();
  await form.locator('[name="address"]').fill('88 Marina Way');
  await form.locator('[name="unit"]').fill('#12-01');
  await form.locator('[name="postalCode"]').fill('018980');
  await form.locator('[name="listingType"]').selectOption('Sale');
  await form.locator('[name="price"]').fill('1,250,000');
  await form.locator('[name="propertyType"]').selectOption('Condo');
  await form.locator('[name="bedrooms"]').fill('3');
  await form.locator('[name="sizeSqft"]').fill('1200');
  await form.getByTestId('btn-save').click();

  // Lands on the detail page.
  await expect(page.getByTestId('listing-address')).toContainText('88 Marina Way');
  await expect(page.getByTestId('listing-price')).toHaveText('S$1,250,000');

  // Another listing so that search/filter actually filter something.
  await createListing(page, { address: '5 Rental Lane', listingType: 'Rent', price: 4000, bedrooms: 2, propertyType: 'HDB' });

  await nav(page, 'listings');
  const rows = page.getByTestId('listing-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: '88 Marina Way' })).toBeVisible();

  // Search by address.
  await page.getByTestId('search').fill('marina');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('88 Marina Way');
  await page.getByTestId('search').fill('');
  await expect(rows).toHaveCount(2);

  // Filter Rent hides the Sale listing.
  await page.getByTestId('filter-type').selectOption('Rent');
  await expect(rows).toHaveCount(1);
  await expect(rows.filter({ hasText: '88 Marina Way' })).toHaveCount(0);
  await expect(rows.first()).toContainText('5 Rental Lane');
  await page.getByTestId('filter-type').selectOption('Sale');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('88 Marina Way');

  // Edit the price → timeline shows "Edited: price …".
  await rows.first().click();
  await expect(page.getByTestId('listing-header')).toBeVisible();
  await page.getByTestId('btn-edit').click();
  await expect(form).toBeVisible();
  await form.locator('[name="price"]').fill('1150000');
  await form.getByTestId('btn-save').click();
  await expect(page.getByTestId('listing-price')).toHaveText('S$1,150,000');
  const timeline = page.getByTestId('listing-timeline');
  await expect(timeline.locator('.timeline-item[data-type="edit"]')).toContainText('Edited: price S$1,250,000 → S$1,150,000');

  // Status → Under offer; history has 2 entries.
  await expect(page.getByTestId('status-history-item')).toHaveCount(1);
  await page.getByTestId('status-select').selectOption('Under offer');
  await expect(page.getByTestId('status-history-item')).toHaveCount(2);
  await expect(page.getByTestId('status-history')).toContainText('Under offer');
  await expect(timeline.locator('.timeline-item[data-type="status"]')).toContainText('Status: Available → Under offer');

  // A Sale listing offers Sold, not Rented.
  const saleOptions = await page.getByTestId('status-select').locator('option').allTextContents();
  expect(saleOptions).toContain('Sold');
  expect(saleOptions).not.toContain('Rented');
});

test('a Rent listing cannot be set to Sold', async ({ page }) => {
  await gotoApp(page);
  const listing = await createListing(page, { address: '7 Lease Road', listingType: 'Rent', price: 3500, bedrooms: 2 });
  await gotoApp(page, `#/listings/${listing.id}`);
  const options = await page.getByTestId('status-select').locator('option').allTextContents();
  expect(options).not.toContain('Sold');
  expect(options).toContain('Rented');

  // The service refuses it too (defence in depth).
  const err = await page.evaluate(async (id) => {
    const { db, services } = window.__crm;
    try {
      await services.setListingStatus(db, id, 'Sold');
      return null;
    } catch (e) {
      return { name: e.name, errors: e.errors };
    }
  }, listing.id);
  expect(err?.name).toBe('ValidationError');
  expect(err?.errors?.status).toBeTruthy();

  // The create form also hides Sold when Rent is chosen.
  await gotoApp(page, '#/listings/new');
  const form = page.getByTestId('listing-form');
  await form.locator('[name="listingType"]').selectOption('Rent');
  await expect(form.locator('label[for="f-price"]')).toContainText('Monthly rent (S$)');
  const createOptions = await form.locator('[name="status"] option').allTextContents();
  expect(createOptions).not.toContain('Sold');
});
