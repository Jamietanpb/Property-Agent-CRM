// §7.2 scenario 11: privacy — PIN lock on reload, wrong/correct PIN, auto-lock (page.clock), PDPA consent
// validation, delete lead fully.
import { test, expect } from '@playwright/test';
import { gotoApp, nav, seed } from './helpers.js';

async function unlock(page, pin) {
  await page.getByTestId('pin-input').fill(pin);
  await page.getByTestId('btn-unlock').click();
}

test('set a PIN, lock on reload, wrong and correct PIN', async ({ page }) => {
  await gotoApp(page);
  await nav(page, 'settings');
  await page.getByTestId('btn-set-pin').click();
  const modal = page.getByTestId('pin-modal');
  await modal.getByTestId('pin-new').fill('1234');
  await modal.getByTestId('pin-confirm').fill('1234');
  await modal.getByTestId('btn-save-pin').click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('pin-status')).toContainText('A PIN is set');

  await page.reload();
  const lock = page.getByTestId('lock-screen');
  await expect(lock).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-locked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'false');
  expect(await page.locator('#app').evaluate((el) => el.children.length)).toBe(0);
  expect(await page.evaluate(() => typeof window.__crm)).toBe('undefined');

  await unlock(page, '0000');
  await expect(page.getByTestId('lock-error')).toBeVisible();
  await expect(page.getByTestId('lock-error')).toContainText('Wrong PIN');
  await expect(lock).toBeVisible();
  expect(await page.locator('#app').evaluate((el) => el.children.length)).toBe(0);

  await unlock(page, '1234');
  await expect(lock).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await page.waitForFunction(() => window.__crm?.ready === true);
  await expect(page.getByTestId('pin-status')).toContainText('A PIN is set');
  await expect(page.locator('html')).not.toHaveAttribute('data-locked', 'true');
});

test('auto-lock after the configured inactivity', async ({ page }) => {
  await page.clock.install();
  await gotoApp(page);
  await seed(page, async ({ db, services }) => {
    await services.setPin(db, '1234', {});
    await services.updateSettings(db, { autoLockMinutes: 1 });
  });
  await page.reload();
  await expect(page.getByTestId('lock-screen')).toBeVisible();
  await unlock(page, '1234');
  await expect(page.getByTestId('lock-screen')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('dashboard')).toBeVisible();

  // Under a minute of inactivity: still unlocked.
  await page.clock.fastForward('00:40');
  await expect(page.getByTestId('lock-screen')).toHaveCount(0);

  await page.clock.fastForward('01:05');
  await expect(page.getByTestId('lock-screen')).toBeVisible();
  await expect(page.getByTestId('dashboard')).toHaveCount(0);
  expect(await page.locator('#app').evaluate((el) => el.children.length)).toBe(0);

  // Unlocking brings the screen back and does not immediately re-lock.
  await unlock(page, '1234');
  await expect(page.getByTestId('lock-screen')).toHaveCount(0);
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await page.clock.fastForward('00:20');
  await expect(page.getByTestId('lock-screen')).toHaveCount(0);
});

test('PDPA: consent requires a method', async ({ page }) => {
  await gotoApp(page, '#/leads/new');
  const form = page.getByTestId('lead-form');
  await form.locator('[name="name"]').fill('Consent Chua');
  await expect(page.getByTestId('consent-fields')).toBeHidden();
  await form.locator('[name="consentGiven"]').check();
  await expect(page.getByTestId('consent-fields')).toBeVisible();
  await form.getByTestId('btn-save').click();
  await expect(form.getByTestId('field-error-consentMethod')).toBeVisible();
  expect(await page.evaluate(() => window.__crm.db.count('leads'))).toBe(0);

  await form.locator('[name="consentMethod"]').selectOption('WhatsApp');
  await form.getByTestId('btn-save').click();
  await expect(page.getByTestId('lead-name')).toHaveText('Consent Chua');
  await expect(page.getByTestId('lead-details')).toContainText('Yes — WhatsApp');
  const lead = (await page.evaluate(() => window.__crm.db.getAll('leads')))[0];
  expect(lead.consentGiven).toBe(true);
  expect(lead.consentMethod).toBe('WhatsApp');
  expect(lead.consentDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // The list can filter leads without consent.
  await seed(page, async ({ db, services }) => { await services.createLead(db, { name: 'No Consent Ng' }); });
  await gotoApp(page, '#/leads');
  await expect(page.getByTestId('lead-row')).toHaveCount(2);
  await page.getByTestId('filter-no-consent').check();
  await expect(page.getByTestId('lead-row')).toHaveCount(1);
  await expect(page.getByTestId('lead-row')).toContainText('No Consent Ng');
});

test('delete a lead fully removes its viewings, follow-ups and activities', async ({ page }) => {
  await gotoApp(page);
  const ids = await seed(page, async ({ db, services }) => {
    const gone = (await services.createLead(db, { name: 'Gone Goh', phone: '91110000' })).lead;
    const keep = (await services.createLead(db, { name: 'Keep Koh', phone: '92220000' })).lead;
    const listing = await services.createListing(db, { address: '8 Privacy Path', listingType: 'Sale', price: 1000000, bedrooms: 3 });
    const t = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
    const v = (await services.scheduleViewing(db, { leadId: gone.id, listingId: listing.id, startAt: t(-1) }, { force: true })).viewing;
    await services.recordViewingOutcome(db, v.id, 'No-show');
    await services.scheduleViewing(db, { leadId: gone.id, listingId: listing.id, startAt: t(2) }, { force: true });
    await services.scheduleViewing(db, { leadId: keep.id, listingId: listing.id, startAt: t(3) }, { force: true });
    await services.createFollowup(db, { title: 'Ring Gone', dueAt: t(1), leadId: gone.id });
    await services.createFollowup(db, { title: 'Ring Keep', dueAt: t(1), leadId: keep.id });
    await services.logInteraction(db, { type: 'note', leadId: gone.id, summary: 'Private note' });
    return { gone: gone.id, keep: keep.id, listing: listing.id };
  });
  const before = await page.evaluate(async (id) => {
    const { db } = window.__crm;
    const [v, f, a] = await Promise.all(['viewings', 'followups', 'activities'].map((s) => db.getAll(s)));
    return { v: v.filter((x) => x.leadId === id).length, f: f.filter((x) => x.leadId === id).length, a: a.filter((x) => x.leadId === id).length };
  }, ids.gone);
  expect(before.v).toBe(2);
  expect(before.f).toBe(2); // manual + no-show
  expect(before.a).toBeGreaterThan(3);

  await gotoApp(page, `#/leads/${ids.gone}`);
  await page.getByTestId('btn-delete-lead').click();
  const dlg = page.getByTestId('confirm-dialog');
  await expect(dlg.getByTestId('btn-confirm')).toBeDisabled();
  await dlg.getByTestId('confirm-input').fill('Gone Goh');
  await dlg.getByTestId('btn-confirm').click();
  await expect(page).toHaveURL(/#\/leads$/);
  await expect(page.getByTestId('lead-row')).toHaveCount(1);
  await expect(page.getByTestId('lead-row')).toContainText('Keep Koh');

  const after = await page.evaluate(async (ids) => {
    const { db } = window.__crm;
    const [leads, v, f, a] = await Promise.all(['leads', 'viewings', 'followups', 'activities'].map((s) => db.getAll(s)));
    const json = JSON.stringify({ v, f, a });
    return {
      lead: leads.some((l) => l.id === ids.gone),
      v: v.filter((x) => x.leadId === ids.gone).length,
      f: f.filter((x) => x.leadId === ids.gone).length,
      a: a.filter((x) => x.leadId === ids.gone).length,
      trace: json.includes(ids.gone) || json.includes('Gone Goh') || json.includes('Private note'),
      keepV: v.filter((x) => x.leadId === ids.keep).length,
      keepF: f.filter((x) => x.leadId === ids.keep).length,
    };
  }, ids);
  expect(after).toEqual({ lead: false, v: 0, f: 0, a: 0, trace: false, keepV: 1, keepF: 1 });
});
