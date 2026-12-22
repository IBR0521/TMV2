import { expect, test } from '@playwright/test';
import { arrangeALoad, pageJpeg } from './support/driver';

/**
 * A load delivered with no POD, and the POD arriving some other way.
 *
 * The broker emailed it, or the driver has no app yet. The office puts it on
 * the load, and the invoice that said "Missing POD" can go. It used to stay
 * blocked for good: the reason was written once, when the invoice was
 * drafted, and the office had nowhere to add a POD anyway.
 */
test.setTimeout(240_000);

test('a POD the office adds lets the waiting invoice go', async ({ page }) => {
  await arrangeALoad(page);

  // Out and back with no paper from the road.
  await page.goto('/loads');
  await page.getByRole('link', { name: /^#\d+$/ }).first().click();
  await page.getByRole('link', { name: 'Open load' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
  const loadUrl = page.url();

  await page.getByRole('button', { name: 'Mark picked up' }).click();
  await expect(page.getByRole('button', { name: 'Mark delivered' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(page.getByText('Delivered').first()).toBeVisible({ timeout: 30_000 });

  // The worker drafts the invoice, and it is waiting on the POD.
  await expect(async () => {
    await page.goto('/billing?view=draft');
    await expect(page.getByRole('region', { name: 'Invoices' })).toContainText('Missing POD', {
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000 });

  await page.getByRole('link', { name: /^INV-\d+$/ }).first().click();
  await expect(page).toHaveURL(/\/billing\/invoices\/[0-9a-f-]{36}$/);
  const invoiceUrl = page.url();
  await expect(page.getByText(/Missing POD\. The invoice stays in draft/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send it' })).toBeDisabled();

  // The load page says what the invoice is waiting on, and takes the POD.
  await page.goto(loadUrl);
  const paperwork = page.getByRole('region', { name: 'Paperwork' });
  await expect(paperwork).toContainText('The invoice is waiting on this: POD.');
  await paperwork.getByLabel('Paper kind').selectOption('pod');
  await paperwork.getByLabel('Paper file').setInputFiles(pageJpeg());
  await paperwork.getByRole('button', { name: 'Add paper' }).click();

  await expect(paperwork.getByRole('button', { name: 'View POD' })).toBeVisible({ timeout: 30_000 });
  await expect(paperwork).toContainText('Added by the office');
  await expect(paperwork).not.toContainText('The invoice is waiting on this');

  // What the invoice prints about the carrier and the customer, put in once.
  await page.goto('/settings/company');
  await page.getByLabel('Phone').fill('(214) 555-0142');
  await page.getByLabel('Invoice email').fill('billing@driverfreight.test');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByLabel('Phone')).toHaveValue('(214) 555-0142');
  await expect(page.getByLabel('Invoice email')).toHaveValue('billing@driverfreight.test');

  await page.goto('/customers');
  await page.getByRole('link', { name: 'Northline Logistics' }).click();
  await page.getByLabel('Billing address').fill('PO Box 1290, Dallas, TX 75201');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByLabel('Billing address')).toHaveValue('PO Box 1290, Dallas, TX 75201', {
      timeout: 5_000,
    });
  }).toPass({ timeout: 30_000 });

  // And the invoice is free to go, with the POD in its packet.
  await page.goto(invoiceUrl);
  await expect(page.getByText(/Missing POD/)).toBeHidden();
  await page.getByRole('button', { name: 'Send it' }).click();
  await expect(page.getByText('Sent').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Packet' })).toContainText('POD');

  // Northline has no billing email, so nothing was emailed — and the note
  // says that, not that they use a portal.
  await expect(page.getByText(/Northline Logistics has no billing email on file/)).toBeVisible();

  // Sent, and still rebuildable: the carrier's details filled in after the
  // fact reach the packet the broker gets next.
  await page.getByRole('button', { name: 'Build it again' }).click();
  await expect(page.getByRole('button', { name: 'Build it again' })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Packet' })).toContainText('POD');
});
