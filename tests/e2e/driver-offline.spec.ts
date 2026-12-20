import { expect, test, type Page } from '@playwright/test';
import { signUp, uniqueAccount } from './support/accounts';
import { arrangeALoad, inviteTheDriver } from './support/driver';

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

/**
 * Resolves once this phone is genuinely carrying the app offline.
 *
 * Four things, and all four are needed. The registration has to have settled
 * — every visit to a driver screen registers again, and while one worker is
 * installing behind another the page can lose its controller for a moment,
 * which is long enough for a reload to go to the network and find it gone.
 * The active worker has to be activated and controlling this page. And the
 * shell has to actually be in the cache: the worker fetches those four
 * screens when it installs, and taking the signal away before that finishes
 * leaves nothing to come back to.
 *
 * Without this the reload below fails with ERR_INTERNET_DISCONNECTED, but
 * only sometimes, and only under `next start` — which is to say only on CI.
 */
async function carryingTheApp(page: Page): Promise<void> {
  await page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker.getRegistration('/d');
      if (!registration) return false;

      // Nothing half-installed behind the one in charge.
      if (registration.installing !== null || registration.waiting !== null) return false;
      if (registration.active === null || registration.active.state !== 'activated') return false;
      if (navigator.serviceWorker.controller === null) return false;

      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        if (await cache.match('/d', { ignoreSearch: true })) return true;
      }

      return false;
    },
    undefined,
    { timeout: 60_000 },
  );
}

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
  // A driver lands on the website like everybody else; this test is the
  // phone app, which opens its own screens at /d.
  await expect(phonePage).toHaveURL(/\/today$/, { timeout: 30_000 });
  await phonePage.goto('/d');
  await expect(phonePage.getByText('Memphis Rail Yard')).toBeVisible({ timeout: 30_000 });
  await expect(phonePage.getByText('Stop 1 of 2 · Pickup')).toBeVisible();

  // Wait for the phone to actually be carrying the app before taking its
  // signal away. The service worker fetches the four shell screens when it
  // installs, and until that has finished and it has claimed the page there
  // is nothing in the cache to come back to — so cutting the network early
  // does not test the offline reload, it tests a blank screen. Fast enough
  // here that it looks instant; on a loaded CI runner it is not.
  if (BUILT) await carryingTheApp(phonePage);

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
    // Patient on purpose: the three of these arrive in their own order after
    // a reload. The screen paints from the service worker's cache, then
    // hydrates the tap out of IndexedDB, and the badge only says "Offline"
    // once the page has read navigator.onLine for itself.
    await expect(phonePage.getByText('You arrived')).toBeVisible({ timeout: 30_000 });
    await expect(phonePage.getByText(/Offline · 1 waiting/)).toBeVisible({ timeout: 30_000 });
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
  // Reloaded until it shows: the worker moves the load a moment after the
  // phone's taps arrive, and a page opened in between keeps what it was
  // given. Waiting on one page load made this pass or fail by timing.
  await expect(async () => {
    await officePage.goto('/loads');
    await expect(officePage.getByText('In transit').first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  await officePage.getByRole('link', { name: /#\d+/ }).first().click();
  await officePage.getByRole('link', { name: 'Open load' }).click();
  await expect(officePage.getByText('Driver arrived')).toBeVisible({ timeout: 30_000 });
  await expect(officePage.getByText('Driver left')).toBeVisible();

  await office.close();
  await phone.close();
});
