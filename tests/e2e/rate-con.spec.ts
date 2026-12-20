import { expect, test, type Page } from '@playwright/test';
import { createCarrier } from './support/accounts';
import { CLEAN, DOES_NOT_ADD_UP, rateConPdf, type RateConSpec } from './support/rate-con';

/**
 * Phase 3b: a rate confirmation becomes a load, through the review step.
 *
 * The whole path is under test — the browser asks where to put the file and
 * uploads it, the document row's trigger queues the worker's job, the worker
 * reads the document and leaves a draft, a card appears on Today, and the
 * review screen writes the load with the same services the manual form uses.
 *
 * With no ANTHROPIC_API_KEY the worker uses the stand-in reader, so each
 * document carries a TM-STANDIN marker saying which of its three answers it
 * wants. That is what makes the test deterministic without spending money, and
 * it is also why the test asserts the stand-in warning is on the screen: a
 * draft nobody read must never look like one that was read.
 */
async function upload(page: Page, spec: RateConSpec): Promise<void> {
  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(spec));
  await page.getByRole('button', { name: 'Read it' }).click();
}

/** The day the stand-in reader will have put on a stop, as the field shows it. */
function inDays(days: number): string {
  const when = new Date();
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

test('a rate con is read, checked and saved as a booked load', async ({ page }) => {
  await createCarrier(page);

  await upload(page, CLEAN);

  // The review screen, once the worker has had its few seconds.
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({
    timeout: 60_000,
  });

  // Nothing read it, and the screen says so in as many words.
  await expect(page.getByText(/No reading key is set up yet/)).toBeVisible();

  // What it claims: the rate off the document, and both stops.
  await expect(page.getByText('$2,712.00').first()).toBeVisible();
  await expect(page.getByText('Memphis Rail Yard').first()).toBeVisible();
  await expect(page.getByText('Atlanta Crossdock').first()).toBeVisible();

  // The broker is not on this carrier's list, so the choice is to add it —
  // never a silent new customer.
  await expect(page.getByLabel('Customer')).toHaveValue('');
  await expect(
    page.getByRole('option', { name: /Add Northline Logistics/ }),
  ).toBeAttached();

  // The appointment came off the document as a time at that dock. The
  // stand-in reader dates its pickup tomorrow, so that a rate con is always
  // for a run that has not happened yet — see worker/ai/stand-in.ts.
  await expect(page.getByLabel('Appointment for stop 1')).toHaveValue(`${inDays(1)}T08:00`);

  await page.getByRole('button', { name: 'Save as booked' }).click();

  // It lands on the load it made, booked, with the money and the stops on it.
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByText('Booked').first()).toBeVisible();
  await expect(page.getByText('Northline Logistics').first()).toBeVisible();
  await expect(page.getByText('$2,712.00').first()).toBeVisible();
  await expect(page.getByText('Memphis Rail Yard').first()).toBeVisible();

  // The same rate con again: read for free off the first reading, and the
  // screen warns that the job is already a load rather than letting somebody
  // make a second one.
  await upload(page, CLEAN);
  await expect(page.getByText(/already carries the reference NL-774120/)).toBeVisible({
    timeout: 60_000,
  });
});

test('a reading that does not add up is refused, and the load can be typed in', async ({
  page,
}) => {
  await createCarrier(page);

  await upload(page, DOES_NOT_ADD_UP);

  // The lines come to $2,220 and the document prints $2,400. Arithmetic can
  // prove that is wrong, so no draft is offered at all.
  await expect(page.getByText('Read, but can’t be booked')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/222000 cents, not the 240000 printed/)).toBeVisible();

  // And the form is right there, which is the whole point of refusing.
  await expect(page.getByRole('button', { name: 'Save as draft' })).toBeVisible();

  /*
   * What it read is shown, even though it is refused.
   *
   * Refusing to offer it as a draft was right. Hiding it was not, and the two
   * got conflated: the screen said the reading did not hold up, over an empty
   * form, and everything the model had found was invisible. The owner hit
   * that on the live site with a manifest the models had read perfectly —
   * seven stores with addresses and appointment windows — and reasonably
   * asked whether the AI worked at all.
   */
  const read = page.getByRole('region', { name: 'What was read' });
  await expect(read).toBeVisible();

  // Shown, not offered: nothing in that panel saves anything.
  await expect(read.getByRole('button')).toHaveCount(0);

  // What the form can take, it has already taken. The reading named the
  // broker's reference and the miles; retyping them off a panel two inches
  // up the same page is not work anybody should be doing.
  await expect(page.getByLabel('Broker reference')).not.toHaveValue('');

  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]+$/);

  /*
   * And the document is on the load, which the screen had been promising
   * since the day it was written and never did. load_id was set in exactly
   * one place — the path where a reading passed its checks — so anybody who
   * was refused and typed the load in got a load with no paperwork on it.
   *
   * The reading comes with it, beside the empty stops panel, because the
   * person standing here is about to add those docks by hand.
   */
  const onTheLoad = page.getByRole('region', { name: 'What was read' });
  await expect(onTheLoad).toBeVisible();
  await expect(onTheLoad).toContainText('Memphis Rail Yard');

  /*
   * And it can be used, which is the part that was missing. Showing somebody
   * the answer and making them type it in again is not a feature — the first
   * version of this screen did exactly that, for seven stops.
   *
   * It makes stops and nothing else: no charge, no status, no customer. The
   * reading was refused over money, and the money is still missing after.
   */
  // Scoped to the panel: "No stops yet" is also in the page title and in
  // Next's route announcer, and an unscoped match finds all three.
  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops).toContainText('No stops yet');

  await onTheLoad.getByRole('button', { name: /Use this reading/ }).click();

  await expect(stops).toContainText('Memphis Rail Yard', { timeout: 30_000 });
  await expect(stops).not.toContainText('No stops yet');

  /*
   * And the rest of it, piece by piece, which is the rule the button runs on:
   * everything the checker had no complaint about goes on, and what it
   * refused does not.
   *
   * This document was refused over money — $2,220 of lines under a $2,400
   * total — so the money stays off. Its broker, their reference and its 612
   * miles were never in question, so they go on. Before this they were left
   * on the page for somebody to copy out, and the estimate sat at zero for
   * want of miles that were printed on the document all along.
   */
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details.getByText('GL-20918')).toBeVisible({ timeout: 30_000 });
  await expect(details.getByText('612 loaded')).toBeVisible();
  // A customer was set: the Customer cell is not the "Not set" placeholder.
  await details.getByRole('button', { name: 'Edit' }).click();
  await expect(details.getByLabel('Customer')).not.toHaveValue('');
  await details.getByRole('button', { name: 'Cancel' }).click();

  // Still not bookable: the rate is what was wrong and nothing here invented
  // one. The revenue is nil and no charge was written.
  const money = page.getByRole('region', { name: 'Money' });
  await expect(money).toContainText('$0.00');
  await expect(page.getByRole('tab', { name: /Charges/ })).toContainText('0');

  // The miles do reach the estimate, which is the whole reason they matter.
  await expect(money).not.toContainText('Miles not entered yet');
});
