import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * A deadline on a stop, typed in when the load is made and changed later.
 *
 * The owner, 21 December 2026: the reader found no delivery date on the
 * paper, and there was nowhere to type one — the stop editor had an
 * appointment and no deadline, and the New load form had neither.
 */
test('a stop takes a deadline when the load is made, and on the load page', async ({ page }) => {
  await createCarrier(page, 'Deadline Freight');
  await page.goto('/loads/new');

  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('Due Date Logistics');
  await page.getByLabel('Rate', { exact: true }).fill('2,000.00');

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Color Plant');
  await page.getByLabel('Stop address').fill('1 Plant Rd, Orange, VA 22960');
  await page.getByLabel('Stop appointment').fill('2026-12-28T09:00');
  await page.getByRole('button', { name: 'Add pickup' }).click();

  // A deadline before the appointment is caught, in words.
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1615');
  await page.getByLabel('Stop address').fill('215 World Commerce Pkwy, St. Augustine, FL 32092');
  await page.getByLabel('Stop appointment').fill('2026-12-30T10:00');
  await page.getByLabel('Stop deadline').fill('2026-12-30T08:00');
  await page.getByRole('button', { name: 'Add delivery' }).click();
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page.getByText('The deadline is before the appointment.')).toBeVisible();

  // Only a deadline: the paper said "deliver by", nothing else.
  const list = page.getByRole('region', { name: 'Stops' });
  await list.getByRole('button', { name: 'Edit stop 2' }).click();
  await page.getByLabel('Stop appointment').fill('');
  await page.getByLabel('Stop deadline').fill('2026-12-30T17:00');
  await page.getByRole('button', { name: 'Save stop' }).click();
  await expect(list).toContainText('Delivery · By Dec 30, 17:00');

  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops).toContainText('Delivery · By Dec 30, 17:00');

  // On the load page: the pickup gets a deadline beside its appointment.
  await stops.getByRole('button', { name: 'Edit stop 1' }).click();
  await expect(page.getByLabel('Deadline', { exact: true })).toBeInViewport();
  await page.getByLabel('Deadline', { exact: true }).fill('2026-12-28T15:00');
  await page.getByRole('button', { name: 'Save stop 1' }).click();
  await expect(stops).toContainText('Pickup · Dec 28, 09:00–15:00');
});
