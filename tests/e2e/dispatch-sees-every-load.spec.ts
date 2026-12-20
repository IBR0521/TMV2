import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * A booked load with no driver is on Dispatch, whatever its dates.
 *
 * The owner, 20 December 2026: a load booked with its pickup two days gone
 * and no delivery time was "Needs a driver 1" on Loads and nowhere on
 * Dispatch, because the board only took loads dated in the week on screen.
 */
test('a booked load whose pickup has passed is still waiting for a driver on Dispatch', async ({ page }) => {
  await createCarrier(page, 'Late Freight');
  await page.goto('/loads/new');

  const past = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('Gone Tuesday Logistics');
  await page.getByLabel('Rate', { exact: true }).fill('1,800.00');

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Orange Mill');
  await page.getByLabel('Stop address').fill('100 Mill Rd, Orange, VA 22960');
  await page.getByLabel('Stop appointment').fill(`${past}T09:00`);
  await page.getByRole('button', { name: 'Add pickup' }).click();

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1615');
  await page.getByLabel('Stop address').fill('1 Store Way, St. Augustine, FL 32092');
  await page.getByRole('button', { name: 'Add delivery' }).click();

  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const number = (await page.getByRole('heading', { level: 1 }).innerText()).match(/#?(\d+)/)?.[1];

  await page.goto('/dispatch');
  const waiting = page.getByRole('region', { name: 'Needs a driver' });
  await expect(waiting).toContainText(`#${number}`);
  await expect(waiting).not.toContainText('Every load has a driver');
});
