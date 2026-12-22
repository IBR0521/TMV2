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

/**
 * A load with no delivery date ends on the board where it should, not at the
 * end of the week (owner, 20 December 2026: "the platform is thinking that
 * this load goes on forever"). Picked up today, 1,100 miles: 22 hours of
 * driving and a rest, so it ends tomorrow, or the day after when the test
 * runs late enough that the truck starts after noon; never the whole week.
 * The block says the date is missing.
 */
test('a load with no delivery date ends on its estimated day and says so', async ({ page }) => {
  await createCarrier(page, 'Open Ended Freight');

  await page.goto('/fleet/drivers/new');
  await page.getByLabel('Driver name').fill('Ray Lowe');
  await page.getByLabel('Home location').fill('Orange, VA');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page.getByText('Ray Lowe').first()).toBeVisible();

  await page.goto('/fleet/units/new');
  await page.getByLabel('Unit number').fill('117');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(page.getByText('117').first()).toBeVisible();

  await page.goto('/loads/new');
  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('No Date Logistics');
  await page.getByLabel('Rate', { exact: true }).fill('3,000.00');
  await page.getByLabel('Total miles', { exact: true }).fill('1100');

  const today = await page.evaluate(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  });
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Orange Mill');
  await page.getByLabel('Stop address').fill('100 Mill Rd, Orange, VA 22960');
  await page.getByLabel('Stop appointment').fill(`${today}T12:00`);
  await page.getByRole('button', { name: 'Add pickup' }).click();
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1738');
  await page.getByLabel('Stop address').fill('675 Tatonka Terrace, The Villages, FL 32162');
  await page.getByRole('button', { name: 'Add delivery' }).click();
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  await page.goto('/dispatch');
  await page.getByRole('button', { name: 'Assign', exact: true }).first().click();
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: 'Ray Lowe' });
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: 'Unit 117' });
  await page.getByRole('button', { name: 'Assign and dispatch' }).click();
  await expect(page.getByText('Every load has a driver')).toBeVisible({ timeout: 30_000 });

  const block = page.getByRole('link', { name: /no delivery date/ });
  await expect(block).toBeVisible();
  // Two or three days from today's column, and the rest of the week open after it.
  const today_ = await page.getByText(/· today$/).count();
  expect(today_).toBe(1);
  const column = await block.evaluate((element) => (element as HTMLElement).style.gridColumn);
  expect(column.replace(/\s/g, '')).toMatch(/^\d+\/span[23]$/);
  await expect(page.getByText('Available').first()).toBeVisible();
});
