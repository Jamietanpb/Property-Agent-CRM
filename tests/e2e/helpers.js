// Shared E2E helpers (spec §7.2). Every test gets a fresh browser context, so IndexedDB starts empty.
import { expect } from '@playwright/test';

export const isPhone = (testInfo) => testInfo.project.name === 'phone';

let loadSeq = 0;

/**
 * Open the app with the e2e test hook and wait for the first route to render. Always a full page load
 * (a goto that differs only in the hash would be a same-document navigation), so views read fresh data.
 */
export async function gotoApp(page, hash = '#/') {
  loadSeq += 1;
  await page.goto(`/?e2e=1&load=${loadSeq}${hash}`);
  await waitReady(page);
}

export async function waitReady(page) {
  await page.waitForSelector('html[data-ready="true"]', { state: 'attached', timeout: 20_000 });
  await page.waitForFunction(() => window.__crm && window.__crm.ready === true);
}

/**
 * Run `fn(crm, arg)` inside the page, where crm = window.__crm ({ db, services, backup, models }).
 * `fn` is serialised, so it may only use its parameters. Returns whatever fn returns (JSON-able).
 */
export async function seed(page, fn, arg = null) {
  return page.evaluate(async ({ src, arg: a }) => {
    // eslint-disable-next-line no-eval
    const f = (0, eval)('(' + src + ')');
    return f(window.__crm, a);
  }, { src: fn.toString(), arg });
}

/** Navigate within the app by hash and wait for the route's root locator (if given). */
export async function go(page, hash, readyLocator) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  if (readyLocator) await expect(readyLocator).toBeVisible();
}

/**
 * Click a nav item by name ('home'|'leads'|'listings'|'pipeline'|'viewings'|'templates'|'settings').
 * On phone, items not in the tab bar are reached through More.
 */
export async function nav(page, name) {
  const item = page.getByTestId(`nav-${name}`);
  if (await item.isVisible()) {
    await item.click();
    return;
  }
  await page.getByTestId('nav-more').click();
  await page.getByTestId(`more-${name}`).click();
}

/** Collect console errors and uncaught page errors. */
export function trackErrors(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

/** Local (Asia/Singapore) date as YYYY-MM-DD, offset by `days`. Runs in Node with the same TZ as the page. */
export function sgDate(days = 0, base = new Date()) {
  const d = new Date(base.getTime() + days * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return parts; // en-CA → YYYY-MM-DD
}

/** ISO string for an SGT local date + time (SGT is a fixed UTC+8, no DST). */
export function sgISO(dateStr, timeStr = '09:00') {
  return new Date(`${dateStr}T${timeStr}:00+08:00`).toISOString();
}

// ---- Seed shortcuts (run inside the page) ----

export function createLead(page, input) {
  return seed(page, async ({ db, services }, inp) => {
    const res = await services.createLead(db, inp, { allowDuplicate: true });
    return res.lead;
  }, input);
}

export function createListing(page, input, now) {
  return seed(page, async ({ db, services }, { inp, now: n }) => services.createListing(db, inp, n ? { now: n } : {}),
    { inp: input, now: now || null });
}

/** Phone page must not overflow horizontally. */
export async function expectNoHorizontalOverflow(page, width = 390) {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw, `document scrollWidth ${sw} should be <= ${width}`).toBeLessThanOrEqual(width);
}

/**
 * Headless Chrome has no dialer: following a tel: link starts an external-protocol navigation that
 * leaves the page ignoring further input. Record tel: link clicks instead of following them
 * (the app's own click handler — which logs the call — still runs). Call before gotoApp.
 */
export async function stubDialer(page) {
  await page.addInitScript(() => {
    window.__telClicks = [];
    window.addEventListener('click', (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href^="tel:"]') : null;
      if (a) {
        window.__telClicks.push(a.getAttribute('href'));
        e.preventDefault();
      }
    }, true);
  });
}
