// §7.2 scenario 1: the app loads; nav layout per device; every route renders without console errors.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, go, nav, isPhone, trackErrors } from './helpers.js';

test('app loads and shows the right navigation for the device', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await gotoApp(page);
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('dash-digest')).toBeVisible();

  const nav = page.getByTestId('nav');
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  const vp = page.viewportSize();
  const position = await nav.evaluate((el) => getComputedStyle(el).position);

  if (isPhone(testInfo)) {
    // Bottom tab bar: fixed, full width, glued to the bottom edge.
    expect(position).toBe('fixed');
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(vp.height - 1);
    expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
    expect(box.height).toBeLessThan(120);
    for (const id of ['nav-home', 'nav-leads', 'nav-listings', 'nav-pipeline', 'nav-more']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    for (const id of ['nav-viewings', 'nav-templates', 'nav-settings']) {
      await expect(page.getByTestId(id)).toBeHidden();
    }
  } else {
    // Left side nav, 220px wide, full height.
    expect(box.x).toBe(0);
    expect(Math.round(box.width)).toBe(220);
    expect(box.height).toBeGreaterThanOrEqual(vp.height - 1);
    for (const id of ['nav-home', 'nav-leads', 'nav-listings', 'nav-pipeline', 'nav-viewings', 'nav-templates', 'nav-settings']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId('nav-more')).toBeHidden();
  }
  await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('every route renders without console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await gotoApp(page);
  const ids = await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, { name: 'Smoke Lead', phone: '91234567', intent: 'Buy', budgetMax: 1200000 })).lead;
    const listing = await services.createListing(db, { address: '1 Smoke Road', listingType: 'Sale', price: 1100000, bedrooms: 3 });
    const start = new Date(Date.now() + 2 * 86_400_000);
    const { viewing } = await services.scheduleViewing(db, { leadId: lead.id, listingId: listing.id, startAt: start.toISOString() }, { force: true });
    return { lead: lead.id, listing: listing.id, viewing: viewing.id };
  });

  const routes = [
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
  for (const [hash, testid] of routes) {
    await go(page, hash);
    await expect(page.locator('#app').getByTestId(testid).first(), `route ${hash}`).toBeVisible();
    await expect(page.locator('#app .alert-danger'), `route ${hash} shows no error block`).toHaveCount(0);
    await expect(page.getByTestId('not-found')).toHaveCount(0);
  }
  // An unknown route shows "Not found".
  await go(page, '#/nope');
  await expect(page.getByTestId('not-found')).toBeVisible();
  expect(errors).toEqual([]);
});

test('navigation reaches every section and marks the active item', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await gotoApp(page);
  const sections = [
    ['leads', 'lead-list'], ['listings', 'listing-list'], ['pipeline', 'board'],
    ['viewings', 'viewings-panel'], ['templates', 'template-list'], ['settings', 'settings-form'], ['home', 'dashboard'],
  ];
  for (const [name, testid] of sections) {
    await nav(page, name);
    await expect(page.locator('#app').getByTestId(testid).first()).toBeVisible();
    const secondary = ['viewings', 'templates', 'settings'].includes(name);
    const active = isPhone(testInfo) && secondary ? 'nav-more' : `nav-${name}`;
    await expect(page.getByTestId(active)).toHaveAttribute('aria-current', 'page');
  }
  expect(errors).toEqual([]);
});
