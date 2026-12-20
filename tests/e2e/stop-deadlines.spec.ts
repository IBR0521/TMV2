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

/**
 * A deadline changes what the platform says, everywhere it says it.
 *
 * The owner, 21 December 2026: "if deadline is changed or added, then whole
 * thing should do its thing based on what changed". 2,201 miles cannot be
 * driven in a day: a deadline the day after pickup is called out on the load
 * and on the board, and moving the deadline out clears it.
 */
test('a deadline the truck cannot make is called out, and moving it clears it', async ({ page }) => {
  await createCarrier(page, 'Tight Freight');

  await page.goto('/fleet/drivers/new');
  await page.getByLabel('Driver name').fill('Amon R');
  await page.getByLabel('Home location').fill('Orange, VA');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page.getByText('Amon R').first()).toBeVisible();
  await page.goto('/fleet/units/new');
  await page.getByLabel('Unit number').fill('117');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(page.getByText('117').first()).toBeVisible();

  const day = await page.evaluate(() => {
    const at = (offset: number) => {
      const when = new Date(Date.now() + offset * 86_400_000);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
    };
    return { one: at(1), two: at(2), six: at(6) };
  });

  await page.goto('/loads/new');
  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('Costco Run');
  await page.getByLabel('Rate', { exact: true }).fill('6,000.00');
  await page.getByLabel('Total miles', { exact: true }).fill('2201');
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Color Plant');
  await page.getByLabel('Stop address').fill('1 Plant Rd, Orange, VA 22960');
  await page.getByLabel('Stop appointment').fill(`${day.one}T09:00`);
  await page.getByRole('button', { name: 'Add pickup' }).click();
  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1738');
  await page.getByLabel('Stop address').fill('675 Tatonka Terrace, The Villages, FL 32162');
  await page.getByLabel('Stop time zone').selectOption('America/New_York');
  await page.getByLabel('Stop deadline').fill(`${day.two}T12:00`);
  await page.getByRole('button', { name: 'Add delivery' }).click();
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const loadPage = page.url();

  // On the load: the delivery says it will not make it, and when it will get there.
  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops.getByText(/^Misses its deadline · gets there about /)).toBeVisible();

  // On the board, once it has a truck.
  await page.goto('/dispatch');
  await page.getByRole('button', { name: 'Assign', exact: true }).first().click();
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: 'Amon R' });
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: 'Unit 117' });
  await page.getByRole('button', { name: 'Assign and dispatch' }).click();
  await expect(page.getByRole('link', { name: /misses deadline/ })).toBeVisible({ timeout: 30_000 });

  // The deadline moves out by four days: nothing is wrong any more.
  await page.goto(loadPage);
  await stops.getByRole('button', { name: 'Edit stop 2' }).click();
  await page.getByLabel('Deadline', { exact: true }).fill(`${day.six}T12:00`);
  await page.getByRole('button', { name: 'Save stop 2' }).click();
  await expect(stops).toContainText(/Delivery · By \w{3} \d{1,2}, 12:00/);
  await expect(stops.getByText(/Misses its deadline/)).toHaveCount(0);

  await page.goto('/dispatch');
  await expect(page.getByRole('link', { name: /#\d+/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /misses deadline|late/ })).toHaveCount(0);
});
