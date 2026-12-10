// §7.2 scenario 7: matching — only the 1.25M listing matches a 1.2M / 3-bed Buy lead (within 10% tolerance).
import { test, expect } from '@playwright/test';
import { gotoApp, seed } from './helpers.js';

test('lead matches and listing matching leads', async ({ page }) => {
  await gotoApp(page);
  const ids = await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, {
      name: 'Match Goh', phone: '97778888', intent: 'Buy', budgetMax: 1200000, minBedrooms: 3,
    })).lead;
    const mk = (address, listingType, price, bedrooms) => services.createListing(db, { address, listingType, price, bedrooms, propertyType: 'Condo' });
    const target = await mk('1 Target Tower', 'Sale', 1250000, 3);
    await mk('2 Pricey Place', 'Sale', 1400000, 3);
    await mk('3 Rental Rise', 'Rent', 4000, 3);
    await mk('4 Small Street', 'Sale', 1100000, 2);
    const sold = await mk('5 Sold Square', 'Sale', 1000000, 3);
    await services.setListingStatus(db, sold.id, 'Sold');
    return { lead: lead.id, target: target.id };
  });

  await gotoApp(page, `#/leads/${ids.lead}`);
  const matches = page.getByTestId('matches');
  await expect(matches.getByTestId('match-row')).toHaveCount(1);
  const row = matches.getByTestId('match-row').first();
  await expect(row).toContainText('1 Target Tower');
  await expect(row.getByTestId('match-reasons')).toContainText('Over budget by 4%');
  for (const other of ['2 Pricey Place', '3 Rental Rise', '4 Small Street', '5 Sold Square']) {
    await expect(matches).not.toContainText(other);
  }

  await row.getByRole('link', { name: /1 Target Tower/ }).click();
  await expect(page.getByTestId('listing-address')).toContainText('1 Target Tower');
  const leadMatches = page.getByTestId('matches');
  await expect(leadMatches.getByTestId('match-row')).toHaveCount(1);
  await expect(leadMatches.getByTestId('match-row')).toContainText('Match Goh');
  await expect(leadMatches.getByTestId('match-reasons')).toContainText('Over budget by 4%');
});
