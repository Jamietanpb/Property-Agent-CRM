// §7.2 scenario 5: viewings — schedule from lead detail (stage → Viewing), double-booking warning and
// "Save anyway", dashboard, Done + feedback → follow-up, reschedule, No-show → follow-up.
//
// Note: the spec's "at 15:30 → no warning" step contradicts the 30-minute overlap rule once the 15:15
// viewing has been saved anyway (15:15–15:45 overlaps 15:30). The first free slot is 15:45 (touching
// edges are not a conflict), which is what this test uses.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, sgDate } from './helpers.js';

async function scheduleFromLead(page, leadId, time, { expectConflict = false } = {}) {
  await gotoApp(page, `#/leads/${leadId}`);
  await page.getByTestId('lead-header').getByTestId('btn-schedule-viewing').click();
  const form = page.getByTestId('viewing-form');
  await expect(form).toBeVisible();
  await expect(form.getByTestId('lead-select')).toHaveValue(leadId);
  await form.getByTestId('listing-select').selectOption({ index: 1 });
  await form.getByTestId('viewing-date').fill(sgDate(0));
  await form.getByTestId('viewing-time').fill(time);
  await expect(form.getByTestId('viewing-duration')).toHaveValue('30');
  await form.getByTestId('btn-save').click();
  if (expectConflict) {
    const warn = page.getByTestId('conflict-warning');
    await expect(warn).toBeVisible();
    return warn;
  }
  await expect(page.getByTestId('viewing-head')).toBeVisible();
  await expect(page.getByTestId('conflict-warning')).toHaveCount(0);
  return page.url().match(/#\/viewings\/([^?]+)/)[1];
}

test('schedule, conflict, dashboard, feedback, reschedule and no-show', async ({ page }) => {
  await gotoApp(page);
  const { leadId, listingId } = await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, { name: 'Viewer Koh', phone: '91112222', intent: 'Buy', budgetMax: 1500000 })).lead;
    const listing = await services.createListing(db, { address: '10 Viewing Ave', listingType: 'Sale', price: 1200000, bedrooms: 3 });
    return { leadId: lead.id, listingId: listing.id };
  });

  // 1) 15:00 today from lead detail → lead stage becomes Viewing.
  const v1 = await scheduleFromLead(page, leadId, '15:00');
  await expect(page.getByTestId('viewing-head')).toContainText('3:00 pm');
  await gotoApp(page, `#/leads/${leadId}`);
  await expect(page.getByTestId('lead-header').locator('.chip--stage')).toHaveText('Viewing');
  await expect(page.getByTestId('lead-viewing-row')).toHaveCount(1);

  // 2) 15:15 overlaps → conflict warning; "Save anyway" saves it.
  const warn = await scheduleFromLead(page, leadId, '15:15', { expectConflict: true });
  await expect(warn.getByTestId('conflict-row')).toHaveCount(1);
  await expect(warn).toContainText('3:00 pm');
  expect(await page.evaluate(() => window.__crm.db.count('viewings'))).toBe(1);
  await warn.getByTestId('btn-save-anyway').click();
  await expect(page.getByTestId('viewing-head')).toBeVisible();
  const v2 = page.url().match(/#\/viewings\/([^?]+)/)[1];
  expect(await page.evaluate(() => window.__crm.db.count('viewings'))).toBe(2);

  // 3) 15:45 touches the 15:15–15:45 viewing's end → no warning.
  const v3 = await scheduleFromLead(page, leadId, '15:45');
  expect(new Set([v1, v2, v3]).size).toBe(3);

  // Dashboard lists today's viewings.
  await gotoApp(page, '#/');
  const today = page.getByTestId('dash-today-viewings');
  await expect(today.getByTestId('dash-viewing-row')).toHaveCount(3);
  await expect(today.getByTestId('dash-viewing-row').nth(0)).toContainText('3:00 pm');
  await expect(today.getByTestId('dash-viewing-row').nth(1)).toContainText('3:15 pm');
  await expect(today).toContainText('Viewer Koh');
  await expect(today).toContainText('10 Viewing Ave');

  // Done + feedback on the 15:00 viewing → follow-up on lead detail.
  await gotoApp(page, `#/viewings/${v1}`);
  await page.getByTestId('btn-outcome-done').click();
  await expect(page.getByTestId('viewing-outcome')).toContainText('Done');
  const fb = page.getByTestId('feedback-form');
  await expect(fb).toBeVisible();
  await fb.getByTestId('rating-4').check();
  await fb.getByTestId('feedback-objections').fill('Facing west');
  await fb.getByTestId('feedback-next-action').fill('Send floor plan');
  await fb.getByTestId('feedback-due-date').fill(sgDate(1));
  await fb.getByTestId('btn-save-feedback').click();
  await expect(page.getByTestId('feedback-recorded')).toContainText('★4');
  await expect(page.getByTestId('linked-followups')).toContainText('Send floor plan');

  await gotoApp(page, `#/leads/${leadId}`);
  const leadFollowups = page.getByTestId('lead-followups');
  await expect(leadFollowups.getByTestId('followup-row').filter({ hasText: 'Send floor plan' })).toHaveCount(1);
  await expect(page.getByTestId('lead-timeline').locator('.timeline-item[data-type="feedback"]')).toContainText('Feedback ★4: Send floor plan');

  // Reschedule the 15:15 viewing to 10:00 in two days.
  await gotoApp(page, `#/viewings/${v2}`);
  await page.getByTestId('btn-outcome-reschedule').click();
  const rf = page.getByTestId('reschedule-form');
  await expect(rf).toBeVisible();
  await rf.getByTestId('reschedule-date').fill(sgDate(2));
  await rf.getByTestId('reschedule-time').fill('10:00');
  await rf.getByTestId('btn-confirm-reschedule').click();
  await expect(page.getByTestId('link-rescheduled-from')).toBeVisible();
  await expect(page.getByTestId('viewing-outcome')).toContainText('Scheduled');
  await expect(page.getByTestId('viewing-head')).toContainText('10:00 am');
  const v4 = page.url().match(/#\/viewings\/([^?]+)/)[1];
  expect(v4).not.toBe(v2);
  const old = await page.evaluate((id) => window.__crm.db.get('viewings', id), v2);
  expect(old.outcome).toBe('Rescheduled');
  expect(old.rescheduledToId).toBe(v4);
  const fresh = await page.evaluate((id) => window.__crm.db.get('viewings', id), v4);
  expect(fresh.rescheduledFromId).toBe(v2);
  expect(fresh.listingId).toBe(listingId);

  // No-show on the 15:45 viewing → a no-show follow-up.
  await gotoApp(page, `#/viewings/${v3}`);
  await page.getByTestId('btn-outcome-noshow').click();
  await expect(page.getByTestId('viewing-outcome')).toContainText('No-show');
  await expect(page.getByTestId('linked-followups')).toContainText('Follow up no-show: 10 Viewing Ave');
  const noShow = await page.evaluate(() => window.__crm.db.getAll('followups').then((fs) => fs.filter((f) => f.source === 'no-show')));
  expect(noShow).toHaveLength(1);
  expect(noShow[0].dueAt).toBe(new Date(`${sgDate(1)}T09:00:00+08:00`).toISOString());

  await gotoApp(page, `#/leads/${leadId}`);
  await expect(page.getByTestId('lead-followups')).toContainText('Follow up no-show: 10 Viewing Ave');
});

test('a future viewing shows the feedback form after marking it Done', async ({ page }) => {
  await gotoApp(page);
  const vid = await seed(page, async ({ db, services }) => {
    const lead = (await services.createLead(db, { name: 'Future Fu', phone: '93334444' })).lead;
    const listing = await services.createListing(db, { address: '3 Later Lane', listingType: 'Sale', price: 900000, bedrooms: 2 });
    const start = new Date(Date.now() + 3 * 86_400_000);
    return (await services.scheduleViewing(db, { leadId: lead.id, listingId: listing.id, startAt: start.toISOString() })).viewing.id;
  });
  await gotoApp(page, `#/viewings/${vid}`);
  await expect(page.getByTestId('feedback-form')).toHaveCount(0);
  await page.getByTestId('btn-outcome-done').click();
  await expect(page.getByTestId('feedback-form')).toBeVisible();
});
