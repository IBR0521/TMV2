import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';
import { CLEAN, rateConPdf } from './support/rate-con';

/**
 * Keeping track (docs/platform-ui-plan.md, part 2): a load says where it is
 * in the whole job, and the Loads list is sorted into the questions people
 * ask of it.
 */
test('a load shows where it is in the whole job, and the list finds it by question', async ({ page }) => {
  await createCarrier(page, 'Track Freight');

  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // The progress line: booked is done, dispatching is the step waiting, and
  // the money steps are still ahead.
  const progress = page.getByRole('list', { name: /progress/ });
  await expect(progress).toBeVisible();
  const steps = progress.getByRole('listitem');
  await expect(steps).toHaveCount(7);
  await expect(steps.nth(0)).toContainText('Booked');
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(steps.nth(1)).toContainText('Dispatched');
  await expect(steps.nth(6)).toContainText('Driver paid');

  // Nobody is on it yet, so it is under Needs a driver and nowhere money is waiting.
  await page.goto('/loads');
  await expect(page.getByRole('tab', { name: /Needs a driver 1/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Not invoiced 0/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Waiting on payment 0/ })).toBeVisible();

  await page.getByRole('tab', { name: /Needs a driver/ }).click();
  await expect(page).toHaveURL(/view=driver/);
  await expect(page.getByRole('region', { name: 'Loads' }).getByRole('row')).toHaveCount(2);

  // A filter is part of the address, and the views keep it.
  await page.getByLabel('Pickup').selectOption('last30');
  await expect(page).toHaveURL(/when=last30/);
  await expect(page.getByRole('tab', { name: /On the road/ })).toHaveAttribute('href', /when=last30/);
});
