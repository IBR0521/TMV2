import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';
import { CLEAN, rateConPdf } from './support/rate-con';

/**
 * Changing a load without leaving the page it is read on.
 *
 * The complaint this came from: pressing edit on the money sent you to
 * another tab, and the figures you wanted were not editable when you got
 * there. So the test asserts the two things that were wrong — the amount
 * becomes a field in its own row, and the URL never changes — as well as
 * that the number actually sticks.
 */
test('a load is changed where it is read, and the page never moves', async ({ page }) => {
  await createCarrier(page, 'Money Freight');

  // A rate con is the shortest route to a real load that already has a rate.
  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  const onTheLoad = page.url();
  const money = page.getByRole('region', { name: 'Money' });

  await money.getByRole('button', { name: 'Edit' }).click();

  // The figure is now a field, in the row it was being read in.
  const amount = money.getByLabel('Linehaul, dollars');
  await expect(amount).toBeVisible();
  await expect(amount).toHaveValue('2520.00');

  // An amount that does not read is refused, and no total is invented for it.
  await amount.fill('eighteen hundred');
  await expect(page.getByText('An amount should read like')).toBeVisible();
  await expect(money.getByRole('button', { name: 'Save' })).toBeDisabled();

  // A real one is totalled as it is typed, before anything is saved: the
  // rate con's two lines are $2,520 and $192, so this is the new sum.
  await amount.fill('3000');
  await expect(money.getByText('$3,192.00').first()).toBeVisible();

  await money.getByRole('button', { name: 'Save' }).click();

  // Back to reading, with the new figure, and still on the same page.
  await expect(money.getByRole('button', { name: 'Edit' })).toBeVisible({ timeout: 30_000 });
  await expect(money.getByRole('textbox')).toHaveCount(0);
  await expect(page).toHaveURL(onTheLoad);

  // And it was written, not just shown.
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Money' }).getByText('$3,192.00').first(),
  ).toBeVisible();

  /*
   * The details are on the load too, not on a page of their own. This load
   * used to have an Edit button in its header that went to /loads/<id>/edit,
   * the only such route in the app — every other record carries its own form.
   */
  // They read as text until Edit, like Money, and go back to text on Save.
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details.getByLabel('Notes')).toHaveCount(0);
  await details.getByRole('button', { name: 'Edit' }).click();

  await details.getByLabel('Notes').fill('Gate code 4417.');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details.getByLabel('Notes')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Details' }).getByText('Gate code 4417.')).toBeVisible();

  /*
   * A stop time is recorded from a button on the stop the truck is at. The
   * time fields used to sit open under the stops on every load, so the page
   * read as a form somebody had abandoned halfway.
   */
  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops.getByLabel('Arrival time')).toHaveCount(0);
  await stops.getByRole('button', { name: 'Record arrival' }).click();
  // Starts at the time it is now at that dock, so the usual case is one click.
  await expect(stops.getByLabel('Arrival time')).not.toHaveValue('');
  await stops.getByRole('button', { name: 'Save' }).click();
  await expect(stops.getByRole('button', { name: 'Record departure' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(stops.getByLabel('Arrival time')).toHaveCount(0);
  await expect(stops.getByText(/Arrived /)).toBeVisible();
  await expect(page).toHaveURL(onTheLoad);

  // Nothing sends you away any more, and there is nowhere to be sent.
  await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
  const gone = await page.request.get(`${onTheLoad}/edit`);
  expect(gone.status()).toBe(404);

  /*
   * And a load with no money on it at all — the case that started this, a
   * reading that failed and left nothing behind. Editing figures is no use
   * when there are none, so the first one goes in here too.
   */
  await page.goto('/loads/new');
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const emptyLoad = page.url();

  const empty = page.getByRole('region', { name: 'Money' });
  // No figures, so the button says what it can actually do.
  await empty.getByRole('button', { name: 'Add a charge' }).click();

  await empty.getByLabel('What the new charge is for').selectOption('detention');
  await empty.getByLabel('New charge, dollars').fill('150');
  // Totalled before it is saved, same as an edit.
  await expect(empty.getByText('$150.00').first()).toBeVisible();

  await empty.getByRole('button', { name: 'Save' }).click();
  await expect(empty.getByRole('button', { name: 'Edit' })).toBeVisible({ timeout: 30_000 });

  await page.reload();
  const saved = page.getByRole('region', { name: 'Money' });
  await expect(saved.getByText('Detention')).toBeVisible();
  await expect(saved.getByText('$150.00').first()).toBeVisible();
  await expect(page).toHaveURL(emptyLoad);
});
