// §7.2 scenario 6: dashboard — overdue / due today follow-ups, stale listing (14-day rule), digest counts,
// backup reminder. Data is seeded with past `now` values through the services.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, sgDate, sgISO } from './helpers.js';

test('dashboard sections, digest and backup reminder', async ({ page }) => {
  await gotoApp(page);
  // With no data there is nothing to do and no backup reminder.
  await expect(page.getByTestId('digest-line')).toHaveText('All clear today');
  await expect(page.getByTestId('dash-backup-reminder')).toHaveCount(0);

  const ids = await seed(page, async ({ db, services }, a) => {
    const past = (days) => new Date(Date.now() - days * 86_400_000);
    const lead = (await services.createLead(db, { name: 'Dash Lim', phone: '95556666' }, { now: past(10) })).lead;
    const stale = await services.createListing(db, { address: '20 Stale Street', listingType: 'Sale', price: 800000, bedrooms: 2 }, { now: past(20) });
    const fresh = await services.createListing(db, { address: '1 Fresh Road', listingType: 'Sale', price: 900000, bedrooms: 3 }, { now: past(2) });
    const overdue = await services.createFollowup(db, { title: 'Chase loan letter', dueAt: a.overdueAt, leadId: lead.id }, { now: past(5) });
    const today = await services.createFollowup(db, { title: 'Call back about offer', dueAt: a.todayAt, leadId: lead.id }, { now: past(1) });
    await services.scheduleViewing(db, { leadId: lead.id, listingId: fresh.id, startAt: a.viewingAt }, { now: past(1), force: true });
    return { lead: lead.id, stale: stale.id, fresh: fresh.id, overdue: overdue.id, today: today.id };
  }, {
    overdueAt: sgISO(sgDate(-3), '09:00'),
    todayAt: sgISO(sgDate(0), '23:30'),
    viewingAt: sgISO(sgDate(0), '12:00'),
  });

  await gotoApp(page, '#/');
  await expect(page.getByTestId('digest-line')).toHaveText('1 viewing today · 2 follow-ups due (1 overdue) · 1 stale listing');

  const fu = page.getByTestId('dash-followups');
  const overdueRow = fu.locator(`[data-testid="followup-row"][data-id="${ids.overdue}"]`);
  const todayRow = fu.locator(`[data-testid="followup-row"][data-id="${ids.today}"]`);
  await expect(overdueRow).toBeVisible();
  await expect(overdueRow).toHaveClass(/is-overdue/);
  await expect(overdueRow.getByTestId('overdue-badge')).toHaveText('Overdue · 3d');
  await expect(todayRow).toBeVisible();
  await expect(todayRow).not.toHaveClass(/is-overdue/);
  await expect(todayRow).toContainText('Today');
  // Overdue first, then due today.
  await expect(fu.getByTestId('followup-row').first()).toHaveAttribute('data-id', ids.overdue);

  // Stale listing: created 20 days ago with no activity.
  const staleBox = page.getByTestId('dash-stale-listings');
  await expect(staleBox.getByTestId('stale-row')).toHaveCount(1);
  await expect(staleBox.getByTestId('stale-row')).toContainText('20 Stale Street');
  await expect(staleBox.getByTestId('stale-row')).toContainText('20d');
  await expect(staleBox).not.toContainText('1 Fresh Road');

  // Today's viewing.
  await expect(page.getByTestId('dash-today-viewings').getByTestId('dash-viewing-row')).toHaveCount(1);

  // Backup reminder: data exists and there has never been a backup.
  await expect(page.getByTestId('dash-backup-reminder')).toBeVisible();

  // Logging a note on the stale listing removes it from the list.
  await staleBox.getByTestId('stale-row').click();
  await expect(page.getByTestId('listing-header')).toBeVisible();
  await expect(page.getByTestId('listing-header').getByTestId('stale-badge')).toHaveText('Stale 20d');
  await page.getByTestId('listing-header').getByTestId('btn-log-note').click();
  const noteModal = page.getByTestId('note-modal');
  await noteModal.getByTestId('note-input').fill('Owner says still keen to sell');
  await noteModal.getByTestId('btn-save-note').click();
  await expect(noteModal).toBeHidden();
  await expect(page.getByTestId('listing-header').getByTestId('stale-badge')).toHaveCount(0);

  await gotoApp(page, '#/');
  await expect(page.getByTestId('dash-stale-listings').getByTestId('stale-row')).toHaveCount(0);
  await expect(page.getByTestId('digest-line')).toHaveText('1 viewing today · 2 follow-ups due (1 overdue)');

  // Completing the overdue follow-up removes it.
  await page.getByTestId('dash-followups').locator(`[data-testid="followup-row"][data-id="${ids.overdue}"]`).getByTestId('btn-followup-done').click();
  await expect(page.getByTestId('dash-followups').locator(`[data-id="${ids.overdue}"]`)).toHaveCount(0);
  await expect(page.getByTestId('dash-followups').getByTestId('followup-row')).toHaveCount(1);
  await expect(page.getByTestId('digest-line')).toHaveText('1 viewing today · 1 follow-up due');
  const done = await page.evaluate((id) => window.__crm.db.get('followups', id), ids.overdue);
  expect(done.status).toBe('done');
  expect(done.doneAt).toBeTruthy();
});
