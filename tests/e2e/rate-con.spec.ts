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
  await expect(page.getByText(/Document reading is not switched on/)).toBeVisible();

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

  /*
   * What the form can take, it has already taken (owner, 20 December 2026:
   * the stops were read and shown, and the form still asked for a pickup and
   * a delivery from scratch). The stops it found are in the form's list, the
   * broker is the customer to be made, and the reference and miles are in.
   * The money was the problem, so the rate is left for a person.
   */
  await expect(page.getByLabel('Broker reference')).not.toHaveValue('');
  const form = page.getByRole('region', { name: 'Stops' });
  await expect(form).toContainText('Memphis Rail Yard');
  // The delivery date was printed with no time: it is kept, as the whole day.
  await expect(form).toContainText('Delivery · ');
  await expect(form).toContainText('any time');
  await expect(page.getByLabel('Customer name')).toHaveValue(/gulf lane transport services/i);
  await expect(page.getByLabel('Rate', { exact: true })).toHaveValue('');

  // Read-only above the form, and without the stops twice.
  await expect(read.getByText('Memphis Rail Yard')).toHaveCount(0);

  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]+$/);

  // The load has its stops, broker, reference and miles, and no money: the
  // money is what was wrong and nothing here invented a rate.
  const stops = page.getByRole('region', { name: 'Stops' });
  await expect(stops).toContainText('Memphis Rail Yard', { timeout: 30_000 });
  await expect(stops).toContainText(/Delivery · \w{3} \d{1,2} · any time/);
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details.getByText('GL-20918')).toBeVisible();
  await expect(details.getByText('612 loaded')).toBeVisible();
  await expect(page.getByText(/gulf lane transport services/i).first()).toBeVisible();

  const money = page.getByRole('region', { name: 'Money' });
  await expect(money).toContainText('$0.00');
  await expect(page.getByRole('tab', { name: /Charges/ })).toContainText('0');

  // The miles do reach the estimate, which is the whole reason they matter.
  await expect(money).not.toContainText('Miles not entered yet');
});
