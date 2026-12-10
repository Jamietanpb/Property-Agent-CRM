// §7.2 scenario 8: templates — create with {{lead.name}} {{listing.price}}, preview with sample data,
// use it from the matching listings and check the wa.me text carries the merged price.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, nav } from './helpers.js';

test('create a template, preview it and use it from matches', async ({ page, context }) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>wa stub</p>' }));
  await gotoApp(page);
  const ids = await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, { name: 'Tina Ho', phone: '91234567', intent: 'Buy', budgetMax: 1200000, minBedrooms: 3 })).lead;
    const listing = await services.createListing(db, { address: '1 Target Tower', listingType: 'Sale', price: 1250000, bedrooms: 3 });
    return { lead: lead.id, listing: listing.id };
  });

  await nav(page, 'templates');
  await expect(page.getByTestId('template-list')).toBeVisible();
  await expect(page.getByTestId('template-row')).toHaveCount(5); // seeded defaults
  await page.getByTestId('btn-new-template').click();
  const form = page.getByTestId('template-form');
  await expect(form).toBeVisible();
  await form.getByTestId('template-name').fill('Price note');
  await form.getByTestId('template-body').fill('{{lead.name}} {{listing.price}}');
  await expect(page.getByTestId('template-preview')).toHaveText('Tan Wei Ming S$1,250,000');

  // The insert buttons put a field at the cursor and the preview follows.
  await form.getByTestId('template-body').press('End');
  await form.getByTestId('template-body').pressSequentially(' ');
  await form.getByTestId('insert-listing.bedrooms').click();
  await expect(form.getByTestId('template-body')).toHaveValue('{{lead.name}} {{listing.price}} {{listing.bedrooms}}');
  await expect(page.getByTestId('template-preview')).toHaveText('Tan Wei Ming S$1,250,000 3 beds');
  await form.getByTestId('template-body').fill('{{lead.name}} {{listing.price}}');

  await form.getByTestId('btn-save-template').click();
  await expect(page.getByTestId('template-row')).toHaveCount(6);
  await expect(page.getByTestId('template-row').filter({ hasText: 'Price note' })).toHaveCount(1);
  const saved = await page.evaluate(() => window.__crm.db.getAll('templates').then((t) => t.find((x) => x.name === 'Price note')));
  expect(saved.body).toBe('{{lead.name}} {{listing.price}}');

  // Use it from the lead's matching listings.
  await gotoApp(page, `#/leads/${ids.lead}`);
  const match = page.getByTestId('matches').getByTestId('match-row');
  await expect(match).toHaveCount(1);
  await match.getByTestId('btn-match-whatsapp').click();
  const modal = page.getByTestId('wa-modal');
  await expect(modal).toBeVisible();
  // Preselected "New listing match".
  await expect(modal.getByTestId('template-select').locator('option:checked')).toHaveText('New listing match');
  await modal.getByTestId('template-select').selectOption({ label: 'Price note' });
  await expect(modal.getByTestId('wa-message')).toHaveValue('Tina Ho S$1,250,000');
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    modal.getByTestId('btn-send-whatsapp').click(),
  ]);
  await popup.waitForLoadState();
  expect(popup.url()).toMatch(/^https:\/\/wa\.me\/6591234567\?text=/);
  expect(popup.url()).toContain('S%241%2C250%2C000');
  await popup.close();

  const acts = await page.evaluate((id) => window.__crm.services.getTimeline(window.__crm.db, { leadId: id }), ids.lead);
  const wa = acts.find((a) => a.type === 'whatsapp');
  expect(wa.meta.templateId).toBe(saved.id);
  expect(wa.listingId).toBe(ids.listing);
});
