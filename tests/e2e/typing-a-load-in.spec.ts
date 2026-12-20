import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * A load typed in whole, with nothing else running.
 *
 * When the reader was down there was no real way to add a load: the form made
 * an empty draft, and every stop needed a place saved on another screen first
 * (owner's walkthrough, 20 December 2026). Now the customer, both stops and
 * the rate go in on one screen — new customer and new places included — and it
 * is booked in one click. Nothing here waits on the reader or the worker.
 */
test('a load is typed in whole, with several deliveries in one go, and booked', async ({ page }) => {
  await createCarrier(page, 'Typed Freight');
  await page.goto('/loads/new');

  // Booking asks for what any booking needs, and says so field by field.
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page.getByText('Choose the customer, or save it as a draft.')).toBeVisible();
  await expect(page.getByText('Enter the rate, or save it as a draft.')).toBeVisible();
  await expect(page).toHaveURL(/\/loads\/new$/);

  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('Lone Star Logistics');
  await page.getByLabel('Rate', { exact: true }).fill('2,450.00');
  await page.getByLabel('Broker reference').fill('LSL-88214');
  await page.getByLabel('Total miles', { exact: true }).fill('412');

  // The pickup, then three deliveries, one after another without leaving the
  // form: after "Add delivery" the editor is empty and ready for the next.
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Sysco Houston DC');
  await page.getByLabel('Stop address').fill('10710 Greens Crossing Blvd, Houston, TX 77038');
  await page.getByLabel('Stop appointment').fill('2026-12-22T08:00');
  await page.getByLabel('Stop reference').fill('PU-5531');
  await page.getByRole('button', { name: 'Add pickup' }).click();

  for (const [name, address] of [
    ['HEB Dallas', '3001 Lake June Rd, Dallas, TX 75217'],
    ['HEB Waco', '1102 N Valley Mills Dr, Waco, TX 76710'],
    ['HEB Austin', '6900 Brodie Ln, Austin, TX 78745'],
  ] as const) {
    await expect(page.getByLabel('Pickup or delivery')).toHaveValue('delivery');
    await page.getByLabel('Stop place').selectOption('new');
    await page.getByLabel('Stop name').fill(name);
    await page.getByLabel('Stop address').fill(address);
    await page.getByRole('button', { name: 'Add delivery' }).click();
  }

  // A pickup added last still goes to the top of the list by itself.
  await page.getByLabel('Pickup or delivery').selectOption('pickup');
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Sysco Fort Worth');
  await page.getByLabel('Stop address').fill('2500 Cullen St, Fort Worth, TX 76107');
  await page.getByRole('button', { name: 'Add pickup' }).click();

  const list = page.getByRole('region', { name: 'Stops' });
  await expect(list).toContainText('2 pickups · 3 deliveries');
  await expect(list.getByText(/^(Pickup|Delivery) · /)).toHaveText([
    /^Pickup/,
    /^Pickup/,
    /^Delivery/,
    /^Delivery/,
    /^Delivery/,
  ]);

  // Removing one is one click.
  await list.getByRole('button', { name: 'Remove stop 5' }).click();
  await expect(list).toContainText('2 pickups · 2 deliveries');

  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // Booked, from the customer, with both stops in order and the rate on it.
  await expect(page.getByText('Booked').first()).toBeVisible();
  await expect(page.getByText('Lone Star Logistics').first()).toBeVisible();
  await expect(page.getByText('$2,450.00').first()).toBeVisible();
  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops.getByText('Sysco Houston DC')).toBeVisible();
  await expect(stops.getByText('Sysco Fort Worth')).toBeVisible();
  await expect(stops.getByText('HEB Dallas')).toBeVisible();
  await expect(stops.getByText('HEB Waco')).toBeVisible();
  await expect(stops.getByText('HEB Austin')).toHaveCount(0);
  await expect(stops.getByText('PU-5531')).toBeVisible();

  // The new places are kept, so the next load picks them from the list.
  await page.goto('/loads/new');
  await expect(page.getByLabel('Stop place').getByRole('option', { name: 'HEB Dallas' })).toHaveCount(1);
  await expect(page.getByLabel('Customer', { exact: true }).getByRole('option', { name: 'Lone Star Logistics' })).toHaveCount(1);
});
