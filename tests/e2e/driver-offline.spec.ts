import { expect, test, type Page } from '@playwright/test';
import { createCarrier, signUp, uniqueAccount } from './support/accounts';
import { CLEAN, rateConPdf } from './support/rate-con';

/**
 * Phase 4a, "done when": arrive and depart while offline, come back online,
 * and the load moves itself.
 *
 * This is the whole spine of the driver app in one run — the office sets a
 * load up and dispatches it, the driver's phone records two taps with the
 * network cut, the phone is reloaded while still offline to prove the app came
 * out of the service worker's cache with the taps intact, and then signal
 * returns and the load becomes in transit with nobody in the office touching
 * it.
 *
 * The load is set up by dropping a rate con, which is phase 3b's path and the
 * shortest route to a real load with two stops and two facilities on it.
 */
async function arrangeALoad(page: Page): Promise<{ driverName: string }> {
  await createCarrier(page, 'Driver Freight');

  const driverName = 'Dee Baker';

  await page.goto('/fleet/drivers/new');
  await page.getByLabel('Driver name').fill(driverName);
  await page.getByLabel('Home location').fill('Memphis, TN');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page.getByText(driverName).first()).toBeVisible();

  await page.goto('/fleet/units/new');
  await page.getByLabel('Unit number').fill('104');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(page.getByText('104').first()).toBeVisible();

  // A real load, from a rate con: two stops, two facilities, booked.
  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // Out it goes.
  await page.goto('/dispatch');
  await page.getByRole('button', { name: 'Assign', exact: true }).first().click();
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: driverName });
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: 'Unit 104' });
  await page.getByRole('button', { name: 'Assign and dispatch' }).click();

  // The board shows blocks, not statuses, so the load leaving the "needs a
  // driver" list is what says it went out.
  await expect(page.getByText('Every load has a driver')).toBeVisible({ timeout: 30_000 });

  return { driverName };
}

/** The invitation from the driver's own page is what links a login to a driver row. */
async function inviteTheDriver(page: Page, email: string): Promise<string> {
  await page.goto('/fleet');
  await page.getByRole('link', { name: 'Dee Baker' }).first().click();

  await page.getByLabel('Their email').fill(email);
  await page.getByRole('button', { name: 'Invite to the app' }).click();

  const row = page.getByRole('region', { name: 'Driver app' });
  await expect(row).toContainText(email, { timeout: 30_000 });

  // textContent runs the row's words together, the "Copy link" button
  // included, so the token is matched by its own shape: 43 url-safe
  // characters, as team.ts makes it.
  const text = (await row.textContent()) ?? '';
  const link = text.match(/https?:\/\/\S+?\/join\/[A-Za-z0-9_-]{43}/)?.[0];
  if (link === undefined) throw new Error(`no invitation link in: ${text}`);

  return link;
}

// The office sets a load up, a second browser drives it, and a worker applies
// the result: more steps than any other test here, and worth the minutes.
test.setTimeout(240_000);

/**
 * Whether the app under test was built.
 *
 * Reloading with no network needs the service worker to have the app's
 * JavaScript in its cache, and `next dev` serves chunks on demand under names
 * that change with every compile, so there is nothing cacheable to come back
 * to. CI runs `pnpm build && pnpm start`, where it works; locally run it the
 * same way and set the flag:
 *
 *     pnpm build && PORT=3100 pnpm start
 *     PORT=3100 TM_E2E_BUILT=1 pnpm e2e
 *
 * Everything else in this test runs either way. Gating the one assertion that
 * cannot hold under `pnpm dev` is better than a test that only passes in CI.
 */
const BUILT = process.env.CI !== undefined || process.env.TM_E2E_BUILT === '1';

test('a driver works a load with no signal, and the load moves on its own', async ({ browser }) => {
  const office = await browser.newContext();
  const officePage = await office.newPage();

  await arrangeALoad(officePage);

  const driver = uniqueAccount('driver');
  const link = await inviteTheDriver(officePage, driver.email);

  // The driver's own phone.
  const phone = await browser.newContext();
  const phonePage = await phone.newPage();

  await signUp(phonePage, driver.email, driver.name);
  await expect(phonePage).toHaveURL(/\/onboarding$/);

  await phonePage.goto(new URL(link).pathname);
  await phonePage.getByRole('button', { name: 'Accept invitation' }).click();

  // Accepting lands on /today, which sends a driver to their own app: the
  // office shell is not theirs to see.
  await expect(phonePage).toHaveURL(/\/d$/, { timeout: 30_000 });
  await expect(phonePage.getByText('Memphis Rail Yard')).toBeVisible({ timeout: 30_000 });
  await expect(phonePage.getByText('Stop 1 of 2 · Pickup')).toBeVisible();

  // The signal goes. Everything from here happens on the phone alone.
  await phone.setOffline(true);

  await phonePage.getByRole('button', { name: "I've arrived" }).click();

  // The screen answers immediately, which is the point: a button that appears
  // to do nothing gets pressed again.
  await expect(phonePage.getByText('You arrived')).toBeVisible();
  await expect(phonePage.getByText(/Offline · 1 waiting/)).toBeVisible();
  await expect(phonePage.getByRole('button', { name: 'Loaded and leaving' })).toBeVisible();

  // Reloaded with no network at all: the app comes out of the service worker's
  // cache, hydrates from IndexedDB, and the tap is still on the phone.
  if (BUILT) {
    await phonePage.reload();
    await expect(phonePage.getByText('Memphis Rail Yard')).toBeVisible({ timeout: 30_000 });
    await expect(phonePage.getByText('You arrived')).toBeVisible();
    await expect(phonePage.getByText(/Offline · 1 waiting/)).toBeVisible();
  } else {
    test.info().annotations.push({
      type: 'not checked',
      description: 'the offline reload needs a built app; see BUILT in this file',
    });
  }

  await phonePage.getByRole('button', { name: 'Loaded and leaving' }).click();
  await expect(phonePage.getByText(/Offline · 2 waiting/)).toBeVisible();

  // Signal returns. The app sends both taps itself, in the order they
  // happened, because signal coming back is what it listens for — a phone has
  // no background sync to lean on. Nothing is reloaded here on purpose:
  // reloading would abort the very request under test.
  await phone.setOffline(false);

  await expect(phonePage.getByText(/waiting/)).toBeHidden({ timeout: 60_000 });

  // And the office, which nobody has touched, now has the load in transit —
  // the first automatic action in TruckMates — with the driver's own times on
  // its history.
  await officePage.goto('/loads');
  await expect(officePage.getByText('In transit').first()).toBeVisible({ timeout: 60_000 });

  await officePage.getByRole('link', { name: /#\d+/ }).first().click();
  await expect(officePage.getByText('Driver arrived')).toBeVisible({ timeout: 30_000 });
  await expect(officePage.getByText('Driver left')).toBeVisible();

  await office.close();
  await phone.close();
});
