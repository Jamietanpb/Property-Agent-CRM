// §7.2 scenario 13: responsive — no horizontal page overflow at 390px on every main route (with realistic,
// long data), nav tap targets ≥ 44px on phone, two-column lead detail on desktop.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, go, isPhone, expectNoHorizontalOverflow } from './helpers.js';

async function seedData(page) {
  return seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, {
      name: 'Bartholomew Alexander Tan Wei Ming Jonathan', phone: '91234567', email: 'bartholomew.alexander.tan@example-really-long-domain.com.sg',
      intent: 'Buy', budgetMin: 1000000, budgetMax: 1300000, minBedrooms: 3, propertyTypes: ['Condo', 'HDB'],
      temperature: 'Hot', source: 'PropertyGuru', remarks: 'Wants a high floor unit near an MRT station with a north-south facing layout.',
    })).lead;
    const listing = await services.createListing(db, {
      address: '123 Upper Bukit Timah Road Extremely Long Residential Address Name', unit: '#18-1234', postalCode: '588177',
      listingType: 'Sale', price: 1250000, bedrooms: 3, bathrooms: 2, propertyType: 'Condo', sizeSqft: 1200,
      ownerName: 'Owner With A Long Name', ownerPhone: '98765432', description: 'Spacious unit. '.repeat(20),
    });
    await services.createListing(db, { address: 'Rent Place', listingType: 'Rent', price: 4200, bedrooms: 2 });
    const start = new Date(Date.now() + 86_400_000);
    start.setHours(15, 0, 0, 0);
    const { viewing } = await services.scheduleViewing(db, { leadId: lead.id, listingId: listing.id, startAt: start.toISOString() }, { force: true });
    const past = new Date(Date.now() - 86_400_000 * 2);
    await services.createFollowup(db, { title: 'Send the floor plan and the latest valuation report', dueAt: past.toISOString(), leadId: lead.id, listingId: listing.id });
    await services.logInteraction(db, { type: 'note', leadId: lead.id, listingId: listing.id, summary: 'A rather long note '.repeat(10) });
    return { lead: lead.id, listing: listing.id, viewing: viewing.id };
  });
}

const routes = (ids) => [
  ['#/', 'dashboard'],
  ['#/leads', 'lead-row'],
  ['#/leads/new', 'lead-form'],
  [`#/leads/${ids.lead}`, 'lead-header'],
  [`#/leads/${ids.lead}/edit`, 'lead-form'],
  ['#/listings', 'listing-row'],
  ['#/listings/new', 'listing-form'],
  [`#/listings/${ids.listing}`, 'listing-header'],
  [`#/listings/${ids.listing}/edit`, 'listing-form'],
  ['#/pipeline', 'board'],
  ['#/viewings', 'viewing-row'],
  ['#/viewings/new', 'viewing-form'],
  [`#/viewings/${ids.viewing}`, 'viewing-head'],
  ['#/templates', 'template-list'],
  ['#/settings', 'settings-form'],
  ['#/more', 'more-list'],
];

test('no horizontal page overflow on any main route', async ({ page }, testInfo) => {
  await gotoApp(page);
  const ids = await seedData(page);
  const width = page.viewportSize().width;
  for (const [hash, testid] of routes(ids)) {
    await go(page, hash);
    await expect(page.locator('#app').getByTestId(testid).first(), hash).toBeVisible();
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw, `${hash}: document scrollWidth ${sw} > ${width}`).toBeLessThanOrEqual(width);
  }
  if (isPhone(testInfo)) {
    // The spec's named routes, checked against 390px explicitly.
    for (const hash of ['#/', '#/leads', '#/listings/new']) {
      await go(page, hash);
      await expect(page.locator('#app > *').first()).toBeVisible();
      await expectNoHorizontalOverflow(page, 390);
    }
  }
});

test('phone: no overflow with a modal open and the nav tap targets are at least 44px', async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), 'phone only');
  await gotoApp(page);
  const ids = await seedData(page);
  for (const id of ['nav-home', 'nav-leads', 'nav-listings', 'nav-pipeline', 'nav-more']) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box.height, `${id} height`).toBeGreaterThanOrEqual(44);
    expect(box.width, `${id} width`).toBeGreaterThanOrEqual(44);
  }
  await go(page, `#/leads/${ids.lead}`);
  await page.getByTestId('lead-header').getByTestId('btn-whatsapp').click();
  await expect(page.getByTestId('wa-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, 390);
  // Bottom sheet on phone: it reaches the bottom edge.
  const sheet = await page.getByTestId('wa-modal').boundingBox();
  expect(Math.round(sheet.y + sheet.height)).toBeGreaterThanOrEqual(844 - 2);
});

test('desktop: lead detail is two-column', async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), 'desktop only');
  await gotoApp(page);
  const ids = await seedData(page);
  await go(page, `#/leads/${ids.lead}`);
  const main = page.locator('#app .two-col > .col-main');
  const side = page.locator('#app .two-col > .col-side');
  await expect(main).toBeVisible();
  await expect(side).toBeVisible();
  await expect(side.getByTestId('lead-timeline')).toBeVisible();
  await expect(main.getByTestId('matches')).toBeVisible();
  const m = await main.boundingBox();
  const s = await side.boundingBox();
  expect(s.x).toBeGreaterThanOrEqual(m.x + m.width - 1); // side column is to the right
  expect(Math.abs(s.y - m.y)).toBeLessThan(5); // and starts at the same height
});
