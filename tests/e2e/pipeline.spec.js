// §7.2 scenario 4: pipeline board — 6 columns, phone horizontal scroll, move-to, Lost modal with reason.
import { test, expect } from '@playwright/test';
import { gotoApp, seed, isPhone } from './helpers.js';

const STAGES = ['New', 'Contacted', 'Viewing', 'Offer', 'Won', 'Lost'];

async function seedThree(page) {
  return seed(page, async ({ db, services }) => {
    const out = {};
    for (const [name, temperature] of [['Ann Tan', 'Hot'], ['Ben Lee', 'Warm'], ['Cai Ng', 'Cold']]) {
      out[name] = (await services.createLead(db, { name, temperature, intent: 'Buy', budgetMax: 1000000 })).lead.id;
    }
    return out;
  });
}

test('board columns, move-to, Lost with reason', async ({ page }, testInfo) => {
  await gotoApp(page);
  const ids = await seedThree(page);
  await gotoApp(page, '#/pipeline');

  const board = page.getByTestId('board');
  await expect(board).toBeVisible();
  await expect(board.locator('.kanban-column')).toHaveCount(6);
  for (const s of STAGES) await expect(page.getByTestId(`kanban-column-${s}`)).toHaveCount(1);
  const newCol = page.getByTestId('kanban-column-New');
  await expect(newCol.getByTestId('lead-card')).toHaveCount(3);
  await expect(newCol.getByTestId('column-count')).toHaveText('3');

  if (isPhone(testInfo)) {
    const { sw, cw, snap } = await board.evaluate((el) => ({
      sw: el.scrollWidth, cw: el.clientWidth, snap: getComputedStyle(el).scrollSnapType,
    }));
    expect(sw).toBeGreaterThan(cw);
    expect(snap).toContain('x');
    expect(snap).toContain('mandatory');
    const colW = await newCol.evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.abs(colW - 390 * 0.85)).toBeLessThan(3);
  } else {
    // All 6 columns are at least 180px wide.
    for (const s of STAGES) {
      const w = await page.getByTestId(`kanban-column-${s}`).evaluate((el) => el.getBoundingClientRect().width);
      expect(w).toBeGreaterThanOrEqual(180);
    }
  }

  // New → Contacted via move-to.
  const ann = page.locator(`[data-testid="lead-card"][data-id="${ids['Ann Tan']}"]`);
  await ann.getByTestId('move-to').selectOption('Contacted');
  await expect(page.getByTestId('kanban-column-Contacted').locator(`[data-id="${ids['Ann Tan']}"]`)).toBeVisible();
  await expect(newCol.getByTestId('lead-card')).toHaveCount(2);
  await expect(page.getByTestId('kanban-column-Contacted').getByTestId('column-count')).toHaveText('1');

  // Lost needs a reason.
  const ben = page.locator(`[data-testid="lead-card"][data-id="${ids['Ben Lee']}"]`);
  await ben.getByTestId('move-to').selectOption('Lost');
  const modal = page.getByTestId('lost-modal');
  await expect(modal).toBeVisible();
  await modal.getByTestId('btn-confirm-lost').click();
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('field-error-lostReason')).toBeVisible();
  await expect(modal.getByTestId('field-error-lostReason')).toContainText('required');
  await expect(page.getByTestId('kanban-column-Lost').getByTestId('lead-card')).toHaveCount(0);

  await modal.getByTestId('lost-reason').selectOption('Budget mismatch');
  await modal.getByTestId('btn-confirm-lost').click();
  await expect(modal).toBeHidden();
  const lostCard = page.getByTestId('kanban-column-Lost').locator(`[data-id="${ids['Ben Lee']}"]`);
  await expect(lostCard).toBeVisible();
  await expect(lostCard).toContainText('Lost: Budget mismatch');

  // Lead detail shows the lost reason.
  await lostCard.locator('a.lead-card-name').click();
  await expect(page.getByTestId('lead-name')).toHaveText('Ben Lee');
  await expect(page.getByTestId('lost-reason-text')).toContainText('Budget mismatch');
  await expect(page.getByTestId('lead-header').locator('.chip--stage')).toHaveText('Lost');
});

test('desktop drag and drop moves a card', async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), 'Drag and drop is a desktop feature');
  await gotoApp(page);
  const ids = await seedThree(page);
  await gotoApp(page, '#/pipeline');
  const card = page.locator(`[data-testid="lead-card"][data-id="${ids['Cai Ng']}"]`);
  await card.dragTo(page.getByTestId('kanban-column-Offer'));
  await expect(page.getByTestId('kanban-column-Offer').locator(`[data-id="${ids['Cai Ng']}"]`)).toBeVisible();
  const stage = await page.evaluate((id) => window.__crm.db.get('leads', id).then((l) => l.stage), ids['Cai Ng']);
  expect(stage).toBe('Offer');
});
