// §7.2 scenario 12: offline — the service worker serves the app shell with no network, and writes still
// work (IndexedDB). Also checks the manifest and the service worker registration (PWA install basics).
import { test, expect } from '@playwright/test';
import { gotoApp, waitReady } from './helpers.js';

async function waitForController(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload();
    await waitReady(page);
  }
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test('manifest and service worker register', async ({ page }) => {
  await gotoApp(page);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.json');
  const manifest = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]').href;
    const res = await fetch(href);
    return { status: res.status, type: res.headers.get('content-type'), json: await res.json() };
  });
  expect(manifest.status).toBe(200);
  expect(manifest.type).toContain('json');
  expect(manifest.json).toMatchObject({
    name: 'Agent CRM', short_name: 'CRM', start_url: './#/', scope: './', display: 'standalone',
    background_color: '#ffffff', theme_color: '#0f766e',
  });
  const icons = manifest.json.icons;
  expect(icons.some((i) => i.sizes === '192x192')).toBe(true);
  expect(icons.some((i) => i.sizes === '512x512' && (i.purpose || 'any').includes('any'))).toBe(true);
  expect(icons.some((i) => (i.purpose || '').includes('maskable'))).toBe(true);
  for (const icon of icons) {
    const status = await page.evaluate(async (src) => (await fetch(new URL(src, document.baseURI))).status, icon.src);
    expect(status, icon.src).toBe(200);
  }
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#0f766e');

  await waitForController(page);
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return {
      script: reg?.active?.scriptURL || null,
      scope: reg?.scope || null,
      caches: await caches.keys(),
      cachedIndex: !!(await caches.match('./index.html')),
      cachedApp: !!(await caches.match('./js/ui/app.js')),
    };
  });
  expect(sw.script).toMatch(/\/sw\.js$/);
  expect(sw.scope).toBe('http://localhost:5173/');
  expect(sw.caches).toContain('crm-v2');
  expect(sw.cachedIndex).toBe(true);
  expect(sw.cachedApp).toBe(true);
});

test('works offline after the first load', async ({ page, context }) => {
  await gotoApp(page);
  await waitForController(page);
  await context.setOffline(true);
  await page.reload();
  await waitReady(page);
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('nav')).toBeVisible();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);

  // Creating a lead offline works.
  await page.evaluate(() => { location.hash = '#/leads/new'; });
  const form = page.getByTestId('lead-form');
  await expect(form).toBeVisible();
  await form.locator('[name="name"]').fill('Offline Ong');
  await form.locator('[name="phone"]').fill('91239876');
  await form.getByTestId('btn-save').click();
  await expect(page.getByTestId('lead-name')).toHaveText('Offline Ong');
  await page.evaluate(() => { location.hash = '#/leads'; });
  await expect(page.getByTestId('lead-row')).toHaveCount(1);

  // A cold offline load of another route also works (navigation falls back to the cached shell).
  await page.goto('/?e2e=1&offline=2#/pipeline');
  await waitReady(page);
  await expect(page.getByTestId('board')).toBeVisible();
  await expect(page.getByTestId('lead-card')).toHaveCount(1);
  await context.setOffline(false);
});
