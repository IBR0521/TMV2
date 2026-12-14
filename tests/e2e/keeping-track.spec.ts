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

/**
 * Layout (docs/platform-ui-plan.md, part 4): a load opens beside the list or
 * board it was clicked on, and the board moves a week at a time.
 */
test('a load opens beside the list and the board, and the board moves by the week', async ({ page }) => {
  await createCarrier(page, 'Panel Freight');

  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const loadUrl = page.url();

  // From the list: the panel opens, the list stays, and the address says so.
  await page.goto('/loads?view=driver');
  await page.getByRole('link', { name: /^#\d+$/ }).first().click();
  await expect(page).toHaveURL(/view=driver&load=[0-9a-f-]{36}/);
  const panel = page.getByRole('complementary', { name: /^Load #\d+$/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Who has it')).toBeVisible();
  await expect(panel.getByText('Nobody yet')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Needs a driver 1/ })).toBeVisible();

  // Escape closes it and keeps the view.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/loads\?view=driver$/);

  // The full page is one click away.
  await page.getByRole('link', { name: /^#\d+$/ }).first().click();
  await panel.getByRole('link', { name: 'Open load' }).click();
  await expect(page).toHaveURL(loadUrl);

  // The board: a week, and the arrows move it. Off this week, a Today
  // button comes back to it.
  await page.goto('/dispatch');
  // The page's own button, not the Today item in the menu.
  const today = page.getByRole('main').getByRole('link', { name: 'Today', exact: true });
  await expect(today).toBeHidden();
  await page.getByRole('link', { name: 'Next days' }).click();
  await expect(page).toHaveURL(/\/dispatch\?from=\d{4}-\d{2}-\d{2}$/);
  await today.click();
  await expect(page).toHaveURL(/\/dispatch$/);
});
