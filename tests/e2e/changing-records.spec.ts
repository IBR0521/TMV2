import { expect, test, type Page } from '@playwright/test';
import { createCarrier } from './support/accounts';
import { CLEAN, rateConPdf } from './support/rate-con';

/**
 * Everything that can be added can be changed.
 *
 * Charges, stops, contacts, paperwork and costs used to have Add and Remove
 * and nothing else. Correcting a charge's amount added a second line, and the
 * load's profit counted both (live site, December 2026). Each test changes a
 * record and checks it was replaced, not joined by another.
 */

async function bookedLoad(page: Page): Promise<void> {
  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
}

test('a charge is changed in place, not added to', async ({ page }) => {
  await createCarrier(page, 'Charge Freight');
  await bookedLoad(page);

  await page.getByRole('tab', { name: /^Charges/ }).click();
  const charges = page.getByRole('region', { name: 'Charges' });
  await expect(charges.getByRole('button', { name: 'Edit' })).toHaveCount(2);

  await charges.getByRole('button', { name: 'Edit' }).first().click();
  await expect(charges.getByLabel('Amount')).toHaveValue('2520.00');
  await charges.getByLabel('Amount').fill('2600');
  await charges.getByRole('button', { name: 'Save changes' }).click();

  // Still two lines, and the rate is the new sum: $2,600 + $192.
  await expect(charges.getByRole('button', { name: 'Add charge' })).toBeVisible({ timeout: 30_000 });
  await expect(charges.getByRole('button', { name: 'Edit' })).toHaveCount(2);
  await expect(charges.getByText('$2,792.00')).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: /^Charges/ }).click();
  await expect(page.getByRole('region', { name: 'Charges' }).getByText('$2,792.00')).toBeVisible();
});

test('pickups stay above deliveries by themselves, and stops change in place', async ({ page }) => {
  await createCarrier(page, 'Stop Freight');
  await bookedLoad(page);

  const stops = page.getByRole('region', { name: 'Stops' });
  const labels = () => stops.getByText(/^(Pickup|Delivery) · /).allInnerTexts();

  await expect.poll(async () => (await labels()).map((text) => text.split(' ')[0])).toEqual([
    'Pickup',
    'Delivery',
  ]);

  // A second pickup, added after both: it belongs before the delivery.
  await stops.getByRole('button', { name: 'Add a stop' }).click();
  await stops.getByLabel('Pickup or delivery').selectOption('pickup');
  await stops.getByLabel('Facility').selectOption({ index: 1 });
  await stops.getByRole('button', { name: 'Add pickup' }).click();

  await expect.poll(async () => (await labels()).map((text) => text.split(' ')[0])).toEqual([
    'Pickup',
    'Pickup',
    'Delivery',
  ]);

  // A delivery cannot be moved above a pickup: pickups stay on top.
  await expect(stops.getByRole('button', { name: 'Move stop 3 up' })).toBeDisabled();
  await expect(stops.getByRole('button', { name: 'Move stop 2 down' })).toBeDisabled();
  await expect(stops.getByRole('button', { name: 'Move stop 2 up' })).toBeEnabled();

  // A pickup changed into a delivery goes down among the deliveries by itself.
  await stops.getByRole('button', { name: 'Edit stop 1' }).click();
  await stops.getByLabel('Pickup or delivery').selectOption('delivery');
  await stops.getByRole('button', { name: 'Save stop 1' }).click();
  await expect.poll(async () => (await labels()).map((text) => text.split(' ')[0])).toEqual([
    'Pickup',
    'Delivery',
    'Delivery',
  ]);

  // And a stop is changed where it is: its reference, saved over itself.
  await stops.getByRole('button', { name: 'Edit stop 1' }).click();
  await stops.getByLabel('Reference at this stop').fill('PO 55120');
  await stops.getByRole('button', { name: 'Save stop 1' }).click();
  await expect(stops.getByRole('button', { name: 'Add a stop' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await labels()).length).toBe(3);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Stops' }).getByText(/PO 55120/)).toBeVisible();
});

test('a contact, a cost and a piece of paperwork are each changed in place', async ({ page }) => {
  await createCarrier(page, 'Records Freight');

  // A contact.
  await page.goto('/customers/new');
  await page.getByLabel('Customer name').fill('Harbor Line Brokerage');
  await page.getByRole('button', { name: /Add customer|Save/ }).first().click();
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  const contacts = page.getByRole('region', { name: 'Contacts' });
  await contacts.getByLabel('Contact name').fill('Pat Moreno');
  await contacts.getByRole('button', { name: 'Add contact' }).click();
  await contacts.getByRole('button', { name: 'Edit Pat Moreno' }).click();
  await contacts.getByLabel('Contact name').fill('Pat Morena');
  await contacts.getByRole('button', { name: 'Save changes' }).click();
  await expect(contacts.getByText('Pat Morena')).toBeVisible({ timeout: 30_000 });
  await expect(contacts.getByRole('button', { name: 'Remove' })).toHaveCount(1);

  // A cost.
  await page.goto('/costs');
  await page.getByLabel('Amount').fill('42.80');
  await page.getByRole('button', { name: 'Add the cost' }).click();
  const expenses = page.getByRole('region', { name: 'Expenses' });
  await expect(expenses.getByText('$42.80')).toBeVisible({ timeout: 30_000 });

  await expenses.getByRole('link', { name: 'Edit', exact: true }).click();
  const change = page.getByRole('region', { name: 'Change a cost' });
  await expect(change.getByLabel('Amount')).toHaveValue('42.80');
  await change.getByLabel('Amount').fill('48.10');
  await change.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('region', { name: 'Add a cost' })).toBeVisible({ timeout: 30_000 });
  await expect(expenses.getByText('$48.10')).toBeVisible();
  await expect(expenses.getByText('$42.80')).toHaveCount(0);

  // And removed from the same form.
  await expenses.getByRole('link', { name: 'Edit', exact: true }).click();
  await page.getByRole('region', { name: 'Change a cost' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Nothing recorded yet')).toBeVisible({ timeout: 30_000 });

  // Paperwork on a driver.
  await page.goto('/fleet/drivers/new');
  await page.getByLabel('Driver name').fill('Odessa Lane');
  await page.getByLabel('Phone').fill('(214) 555-0123');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page).toHaveURL(/\/fleet\/drivers\/[0-9a-f-]+$/);

  const papers = page.getByRole('region', { name: 'Paperwork' });
  await papers.getByLabel('Expiry date').fill('2027-03-01');
  await papers.getByLabel('Note').fill('Class A');
  await papers.getByRole('button', { name: 'Add document' }).click();
  await expect(papers.getByText(/Class A/)).toBeVisible({ timeout: 30_000 });

  await papers.getByRole('button', { name: /^Edit / }).click();
  await papers.getByLabel('Note').fill('Class A, tanker');
  await papers.getByRole('button', { name: 'Save changes' }).click();
  await expect(papers.getByText(/Class A, tanker/)).toBeVisible({ timeout: 30_000 });
  await expect(papers.getByRole('button', { name: 'Remove' })).toHaveCount(1);
});
