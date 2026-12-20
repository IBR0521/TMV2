import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * A rate by the mile, and the stop editor where the stop is.
 *
 * The owner, 20 December 2026: a load paid $2.80 a mile over 2,201 miles was
 * saved as $2.80 for the whole load, because the form only took an all-in
 * figure. And Edit on the first of fourteen stops opened its form under the
 * fourteenth, off the screen, so the page looked frozen.
 */
test('a rate per mile is worked out over the miles, on the form and on the load', async ({ page }) => {
  await createCarrier(page, 'Mile Freight');
  await page.goto('/loads/new');

  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('American Color');
  await page.getByLabel('The rate is').selectOption('per_mile');
  await page.getByLabel('Rate', { exact: true }).fill('2.80');

  // Per mile needs the miles, and says so before anything is saved.
  await expect(page.getByText('Enter the total miles to work out the load.')).toBeVisible();
  await page.getByLabel('Total miles', { exact: true }).fill('2201');
  await expect(page.getByText('2,201 mi × $2.80 = $6,162.80')).toBeVisible();

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Color Plant');
  await page.getByLabel('Stop address').fill('1 Plant Rd, Orange, VA 22960');
  await page.getByRole('button', { name: 'Add pickup' }).click();
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1615');
  await page.getByLabel('Stop address').fill('1 Store Way, St. Augustine, FL 32092');
  await page.getByRole('button', { name: 'Add delivery' }).click();

  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  const money = page.getByRole('region', { name: 'Money' });
  await expect(money).toContainText('2,201 mi at $2.80');
  await expect(money).toContainText('$6,162.80');

  // On the load, the rate per mile can be changed the same way.
  await money.getByRole('button', { name: 'Edit' }).click();
  await expect(money.getByLabel('Linehaul, how it is paid')).toHaveValue('per_mile');
  await expect(money.getByLabel('Linehaul, dollars').or(money.getByLabel('2,201 mi at $2.80, dollars'))).toHaveValue('2.80');
  await money.getByLabel(/dollars$/).first().fill('2.90');
  await money.getByRole('button', { name: 'Save' }).click();
  await expect(money).toContainText('2,201 mi at $2.90');
  await expect(money).toContainText('$6,382.90');

  // Back to one figure for the whole load.
  await money.getByRole('button', { name: 'Edit' }).click();
  await money.getByLabel('Linehaul, how it is paid').selectOption('all_in');
  await money.getByLabel(/dollars$/).first().fill('6,500.00');
  await money.getByRole('button', { name: 'Save' }).click();
  await expect(money).toContainText('$6,500.00');
  await expect(money).not.toContainText('mi at');

  // Edit on the first stop opens its form right under it, not after the last.
  const stops = page.getByRole('region', { name: 'Stops' });
  await stops.getByRole('button', { name: 'Edit stop 1' }).click();
  const editor = stops.getByLabel('Pickup or delivery');
  await expect(editor).toBeInViewport();
  // Between stop 1's row and stop 2's (the place names also appear inside
  // the form's own list of places, so the rows are found by their buttons).
  const first = await stops.getByRole('button', { name: 'Edit stop 1' }).boundingBox();
  const second = await stops.getByRole('button', { name: 'Edit stop 2' }).boundingBox();
  const form = await editor.boundingBox();
  expect(first && second && form && form.y > first.y && form.y < second.y).toBe(true);
});
