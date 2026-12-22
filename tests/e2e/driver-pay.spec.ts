import { expect, test, type Browser } from '@playwright/test';
import { signUp, uniqueAccount } from './support/accounts';
import { arrangeALoad, inviteTheDriver } from './support/driver';

/**
 * Phase 6: a week of work becomes pay the driver can read.
 *
 * docs/build-plan.md, phase 6 "done when": "Playwright: Monday card → review
 * exceptions → Approve all → driver sees the statement."
 *
 * The load here is delivered by the office rather than by a POD at a dock,
 * which is deliberate: it leaves the load without a proof of delivery, and a
 * load with no POD is exactly the exception the Settlements screen exists to
 * show. driver-paperwork.spec.ts covers the POD half.
 */
test.setTimeout(240_000);

/**
 * Today in the carrier's own timezone, which is the one a week is cut in.
 *
 * This was new Date().toISOString().slice(0, 10) — UTC — and that agrees with
 * Chicago for eighteen hours a day. In the other six it does not, and when
 * those six fall on a Sunday night the test marks a load delivered into last
 * week and then asks for this one to be built. It contains nothing, and the
 * failure reads as though settlements are broken.
 *
 * Which is how it went: green all evening, red at midnight UTC, red in CI,
 * and the first guess was whatever had been changed an hour earlier.
 *
 * en-CA for the formatting, because it writes dates the way the date input
 * wants them.
 */
const CARRIER_ZONE = 'America/Chicago';

const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CARRIER_ZONE }).format(new Date());

async function aWeekOfWork(browser: Browser) {
  const office = await browser.newContext();
  const officePage = await office.newPage();
  const { driverName } = await arrangeALoad(officePage);

  // How this driver is paid. Without it their loads pay nothing, and the
  // settlement says so rather than quietly settling at zero.
  await officePage.goto('/fleet');
  await officePage.getByRole('link', { name: driverName }).click();
  await expect(officePage.getByRole('region', { name: 'Pay' })).toContainText('no pay deal yet');

  await officePage.getByLabel('Paid by').selectOption('per_mile');
  await officePage.getByLabel('Rate', { exact: true }).fill('0.62');
  await officePage.getByLabel('From', { exact: true }).fill('2026-01-01');
  await officePage.getByRole('button', { name: 'Set the pay' }).click();
  await expect(officePage.getByText('From that day on')).toBeVisible({ timeout: 30_000 });

  // The load out and back: picked up, then delivered. No POD was ever
  // photographed, which is the point.
  await officePage.goto('/loads');
  // A load number opens the load beside the list; the panel goes on to the page.
  await officePage.getByRole('link', { name: /^#\d+$/ }).first().click();
  await officePage.getByRole('link', { name: 'Open load' }).click();
  await officePage.getByRole('button', { name: 'Mark picked up' }).click();
  await expect(officePage.getByRole('button', { name: 'Mark delivered' })).toBeVisible({
    timeout: 30_000,
  });
  await officePage.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(officePage.getByText('Delivered').first()).toBeVisible({ timeout: 30_000 });

  return { office, officePage, driverName };
}

test('a week of work becomes pay the driver can read', async ({ browser }) => {
  const { office, officePage, driverName } = await aWeekOfWork(browser);

  // Build the week this load was delivered in, rather than waiting until
  // Monday for the job to do it.
  await officePage.goto('/pay');
  await officePage.getByLabel('A day in the week to build').fill(today());
  await officePage.getByRole('button', { name: 'Build this week' }).click();
  // The worker does the building; this is the office being told it was asked.
  await expect(officePage.getByText(/Building the week/)).toBeVisible({ timeout: 30_000 });

  /*
   * Both facts, in the same retry.
   *
   * Building a week is two writes by the worker: the settlement, and then
   * the exceptions on it. Waiting only for the driver's name meant the page
   * could be fetched in the gap between them — never on a laptop, where the
   * two land in the same breath, and intermittently in CI, where they do not.
   * The failure then read as "the no-POD exception is broken", which it was
   * not.
   */
  await expect(async () => {
    await officePage.goto('/pay');
    const settlements = officePage.getByRole('region', { name: 'Settlements' });
    await expect(settlements).toContainText(driverName, { timeout: 5_000 });
    // The load has no POD, so it is held out and the settlement comes to
    // nothing until somebody decides.
    await expect(settlements.getByText('Needs a look').first()).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000 });
  await expect(officePage.getByRole('button', { name: /^Approve all/ })).toBeHidden();

  await officePage.getByRole('link', { name: driverName }).click();
  await expect(officePage.getByText('no proof of delivery')).toBeVisible();

  await officePage.getByRole('button', { name: 'Pay it anyway' }).click();
  await expect(officePage.getByText('is on this settlement')).toBeVisible({ timeout: 30_000 });

  // 390 miles at 62 cents, from the rate con the load was made out of.
  await expect(officePage.getByText('$241.80').first()).toBeVisible();

  // Then the week is approved in one click, from the list.
  await officePage.goto('/pay');
  await officePage.getByRole('button', { name: /^Approve all/ }).click();
  // The notice, not the empty state the approval leaves behind: once there is
  // nothing left to approve the screen says "Nothing waiting to be approved"
  // too, and /approved/ on its own matches both.
  await expect(officePage.getByText(/\d+ approved\. Nothing left to look at\./)).toBeVisible({
    timeout: 30_000,
  });

  // The driver, on their phone.
  const driver = uniqueAccount('driver');
  const link = await inviteTheDriver(officePage, driver.email);

  const phone = await browser.newContext();
  const phonePage = await phone.newPage();

  await signUp(phonePage, driver.email, driver.name);
  await expect(phonePage).toHaveURL(/\/onboarding$/);

  await phonePage.goto(new URL(link).pathname);
  await phonePage.getByRole('button', { name: 'Accept invitation' }).click();
  // A driver lands on the website like everybody else; this test is the
  // phone app, which opens its own screens at /d.
  await expect(phonePage).toHaveURL(/\/today$/, { timeout: 30_000 });
  await phonePage.goto('/d');

  await phonePage.goto('/d/pay');
  await expect(phonePage.getByText('$241.80').first()).toBeVisible({ timeout: 30_000 });
  await expect(phonePage.getByText('Approved')).toBeVisible();
  await expect(phonePage.getByRole('button', { name: 'Open statement' })).toBeVisible();

  // And pressing it opens the PDF. Until 22 December 2026 this test stopped
  // at the button, and on the live site the button answered "That statement
  // could not be opened": drivers could not read the file.
  // A headless browser downloads a PDF rather than showing it, so what is
  // watched is the signed link being fetched, and that it answered.
  const fetched = phonePage
    .context()
    .waitForEvent('response', {
      predicate: (response) => response.url().includes('/storage/v1/object/sign/'),
      timeout: 30_000,
    });
  await phonePage.getByRole('button', { name: 'Open statement' }).click();
  expect((await fetched).status()).toBe(200);
  await expect(phonePage.getByText('That statement could not be opened.')).toHaveCount(0);

  // And a line they do not recognise goes back to the office, without
  // changing a figure.
  await phonePage.getByRole('button', { name: 'Question this' }).first().click();
  await phonePage.getByLabel('What looks wrong').fill('I make it 410 miles, not 390.');
  await phonePage.getByRole('button', { name: 'Send it' }).click();
  await expect(phonePage.getByText('The office has it')).toBeVisible({ timeout: 30_000 });

  await expect(async () => {
    await officePage.goto('/today');
    await expect(officePage.getByText(/is asking about settlement/)).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 60_000 });

  await expect(officePage.getByText('I make it 410 miles, not 390.')).toBeVisible();

  await office.close();
  await phone.close();
});
