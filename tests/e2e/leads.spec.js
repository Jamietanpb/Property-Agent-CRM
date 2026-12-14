// §7.2 scenario 3: leads — create, phone formatting, duplicate flow, call link, WhatsApp template flow,
// timeline, filters and sort.
import { test, expect } from '@playwright/test';
import { gotoApp, nav, createLead, stubDialer, seed } from './helpers.js';

async function fillLeadForm(page, { name, phone, temperature }) {
  const form = page.getByTestId('lead-form');
  await expect(form).toBeVisible();
  await form.locator('[name="name"]').fill(name);
  if (phone) await form.locator('[name="phone"]').fill(phone);
  if (temperature) await form.locator('[name="temperature"]').selectOption(temperature);
  return form;
}

test('lead create, duplicate, call, WhatsApp, timeline, filter and sort', async ({ page, context }) => {
  // wa.me is not reachable from the sandbox: answer it locally so the popup has a stable URL.
  await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>wa stub</p>' }));

  await stubDialer(page);
  await gotoApp(page);
  await nav(page, 'leads');
  await page.getByTestId('btn-new-lead').click();
  let form = await fillLeadForm(page, { name: 'Tan Wei Ming', phone: '9123 4567', temperature: 'Hot' });
  await form.getByTestId('btn-save').click();

  await expect(page.getByTestId('lead-name')).toHaveText('Tan Wei Ming');
  await expect(page.getByTestId('lead-phone')).toHaveText('+65 9123 4567');

  // Duplicate phone in another format → warning, then "Save anyway".
  await nav(page, 'leads');
  await page.getByTestId('btn-new-lead').click();
  form = await fillLeadForm(page, { name: 'Alice Lim', phone: '+6591234567', temperature: 'Cold' });
  await form.getByTestId('btn-save').click();
  const dup = page.getByTestId('dup-warning');
  await expect(dup).toBeVisible();
  await expect(dup).toContainText('Tan Wei Ming');
  expect(await page.evaluate(() => window.__crm.db.count('leads'))).toBe(1);
  await dup.getByTestId('btn-save-anyway').click();
  await expect(page.getByTestId('lead-name')).toHaveText('Alice Lim');
  expect(await page.evaluate(() => window.__crm.db.count('leads'))).toBe(2);

  const header = page.getByTestId('lead-header');
  const call = header.getByTestId('btn-call');
  await expect(call).toHaveAttribute('href', /^tel:\+65/);
  await expect(call).toHaveAttribute('href', 'tel:+6591234567');
  await call.click();
  expect(await page.evaluate(() => window.__telClicks)).toEqual(['tel:+6591234567']);

  // WhatsApp: pick "Intro", preview shows the merged first name, popup goes to wa.me.
  await header.getByTestId('btn-whatsapp').click();
  const modal = page.getByTestId('wa-modal');
  await expect(modal).toBeVisible();
  await modal.getByTestId('template-select').selectOption({ label: 'Intro' });
  await expect(modal.getByTestId('wa-message')).toHaveValue(/^Hi Alice, this is/);
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    modal.getByTestId('btn-send-whatsapp').click(),
  ]);
  await popup.waitForLoadState();
  expect(popup.url()).toMatch(/^https:\/\/wa\.me\/6591234567\?text=/);
  expect(decodeURIComponent(popup.url().split('?text=')[1])).toMatch(/^Hi Alice, this is/);
  await popup.close();

  // Timeline shows the call and the WhatsApp message; calling moved the lead New → Contacted.
  const timeline = page.getByTestId('lead-timeline');
  await expect(timeline.locator('.timeline-item[data-type="call"]')).toHaveCount(1);
  await expect(timeline.locator('.timeline-item[data-type="whatsapp"]')).toHaveCount(1);
  await expect(timeline.locator('.timeline-item[data-type="whatsapp"]')).toContainText('Intro');
  await expect(header.locator('.chip--stage')).toHaveText('Contacted');

  // A third lead, created last, so that the default (updated) order differs from name order.
  await createLead(page, { name: 'Zed Ong', phone: '98765432', temperature: 'Warm' });

  await nav(page, 'leads');
  const rows = page.getByTestId('lead-row');
  const names = () => page.getByTestId('lead-link').allTextContents();
  await expect(rows).toHaveCount(3);
  await expect(page.getByTestId('lead-count')).toHaveText('3 leads');
  expect((await names())[0]).toBe('Zed Ong');

  // Filter by stage.
  await page.getByTestId('filter-stage').selectOption('Contacted');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Alice Lim');
  await expect(page).toHaveURL(/stage=Contacted/);
  await page.getByTestId('filter-stage').selectOption('');
  await expect(rows).toHaveCount(3);

  // Filter by temperature.
  await page.getByTestId('filter-temperature').selectOption('Hot');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Tan Wei Ming');
  await page.getByTestId('filter-temperature').selectOption('');
  await expect(rows).toHaveCount(3);

  // Sort by name.
  await page.getByTestId('sort').selectOption('name');
  await expect.poll(names).toEqual(['Alice Lim', 'Tan Wei Ming', 'Zed Ong']);
  // Phone search matches digits.
  await page.getByTestId('search').fill('9876');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Zed Ong');
});

test('remarks: shown on the Leads list, edited inline and searchable', async ({ page }) => {
  await gotoApp(page);
  await seed(page, async ({ db, services }) => {
    await services.createLead(db, { name: 'Remy Ong', phone: '91110000', remarks: 'Called, no answer' });
    await services.createLead(db, { name: 'Sara Goh', phone: '91110001' });
  });
  await gotoApp(page, '#/leads');
  const remy = page.getByTestId('lead-row').filter({ hasText: 'Remy Ong' });
  await expect(remy.getByTestId('lead-remarks-text')).toHaveText('Called, no answer');
  const sara = page.getByTestId('lead-row').filter({ hasText: 'Sara Goh' });
  await expect(sara.getByTestId('lead-remarks-text')).toHaveText('Add remarks');

  // Clicking the remarks edits in place (and does not open the lead).
  await sara.getByTestId('btn-edit-remarks').click();
  const input = page.getByTestId('remarks-input');
  await expect(input).toBeFocused();
  await input.fill('WhatsApped 14 Dec');
  await input.press('Enter');
  await expect(page.getByTestId('lead-row').filter({ hasText: 'Sara Goh' }).getByTestId('lead-remarks-text')).toHaveText('WhatsApped 14 Dec');
  expect(page.url()).toContain('#/leads');
  const saved = await page.evaluate(async () => (await window.__crm.db.getAll('leads')).find((l) => l.name === 'Sara Goh'));
  expect(saved.remarks).toBe('WhatsApped 14 Dec');
  expect(saved.remarksUpdatedAt).toBeTruthy();

  // Escape cancels.
  await page.getByTestId('lead-row').filter({ hasText: 'Remy Ong' }).getByTestId('btn-edit-remarks').click();
  await page.getByTestId('remarks-input').fill('should not save');
  await page.getByTestId('remarks-input').press('Escape');
  await expect(page.getByTestId('lead-row').filter({ hasText: 'Remy Ong' }).getByTestId('lead-remarks-text')).toHaveText('Called, no answer');

  // Search finds leads by their remarks.
  await page.getByTestId('search').fill('whatsapped');
  await expect(page.getByTestId('lead-row')).toHaveCount(1);
  await expect(page.getByTestId('lead-row')).toContainText('Sara Goh');
});

test('bulk remarks: select leads, set one remark on all, and the pre-selected link from a send list', async ({ page }) => {
  await gotoApp(page);
  await seed(page, async ({ db, services }) => {
    await services.createLead(db, { name: 'Vik Rao', phone: '97481275' });
    await services.createLead(db, { name: 'Yin Hew', phone: '+65 9761 3220', remarks: 'Old note' });
    await services.createLead(db, { name: 'Zoe Lim', phone: '91234567' });
  });
  const rowOf = (name) => page.getByTestId('lead-row').filter({ hasText: name });

  // Manual: Select → tick two rows → Set remarks (replace by default).
  await gotoApp(page, '#/leads');
  await page.getByTestId('btn-select-leads').click();
  await expect(page.getByTestId('bulk-count')).toHaveText('0 selected');
  await expect(page.getByTestId('btn-bulk-remarks')).toBeDisabled();
  await rowOf('Vik Rao').getByTestId('lead-select').check();
  await rowOf('Yin Hew').locator('.row-sub').click(); // tapping the row toggles it in select mode
  await expect(page.getByTestId('bulk-count')).toHaveText('2 selected');
  expect(page.url()).toContain('#/leads');
  await page.getByTestId('btn-bulk-remarks').click();
  const modal = page.getByTestId('bulk-remarks-modal');
  await expect(modal).toContainText('1 of these already has remarks');
  await expect(modal.getByTestId('bulk-mode-replace')).toBeChecked();
  await modal.getByTestId('bulk-remarks-text').fill('Sent brochure');
  await modal.getByTestId('btn-bulk-save').click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('bulk-bar')).toBeHidden();
  await expect(rowOf('Vik Rao').getByTestId('lead-remarks-text')).toHaveText('Sent brochure');
  await expect(rowOf('Yin Hew').getByTestId('lead-remarks-text')).toHaveText('Sent brochure');
  await expect(rowOf('Zoe Lim').getByTestId('lead-remarks-text')).toHaveText('Add remarks');

  // Link from an outside send list: numbers pre-selected, remark and WhatsApp log pre-filled.
  const remark = 'WhatsApped Resale Essentials 14 Dec';
  await gotoApp(page, `#/leads?select=6597481275,6597613220,6581800469&remark=${encodeURIComponent(remark)}&wa=${encodeURIComponent('Resale Essentials')}`);
  await expect(page.getByTestId('bulk-count')).toHaveText('2 selected');
  await expect(rowOf('Zoe Lim').getByTestId('lead-select')).not.toBeChecked();
  await page.getByTestId('btn-bulk-remarks').click();
  await expect(modal.getByTestId('bulk-remarks-text')).toHaveValue(remark);
  await expect(modal.getByTestId('bulk-log-whatsapp')).toBeChecked();
  await modal.getByTestId('btn-bulk-save').click();
  await expect(rowOf('Vik Rao').getByTestId('lead-remarks-text')).toHaveText(remark);
  await expect(rowOf('Yin Hew').getByTestId('lead-remarks-text')).toHaveText(remark);
  expect(page.url()).not.toContain('select=');
  const vik = await page.evaluate(async () => {
    const { db, services } = window.__crm;
    const lead = (await db.getAll('leads')).find((l) => l.name === 'Vik Rao');
    const tl = await services.getTimeline(db, { leadId: lead.id });
    return { stage: lead.stage, summaries: tl.map((a) => a.summary) };
  });
  expect(vik.stage).toBe('Contacted');
  expect(vik.summaries).toContain('WhatsApp sent (Resale Essentials)');
  expect(vik.summaries.some((s) => s.includes('Sent brochure'))).toBe(true);
});
