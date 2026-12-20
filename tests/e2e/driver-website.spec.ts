import { expect, test } from '@playwright/test';
import { signUp, uniqueAccount } from './support/accounts';
import { arrangeALoad, inviteTheDriver, pageJpeg } from './support/driver';

/**
 * A driver signing in on the website (owner's decision, 15 December 2026).
 *
 * They get the website's layout with their own four sections — Today, Loads,
 * Pay, Settings — and never an office screen. The phone app keeps its own
 * screens at /d; driver-offline.spec.ts and its neighbours cover those.
 */
test.setTimeout(240_000);

test('a driver works their load from the website', async ({ browser }) => {
  const office = await browser.newContext();
  const officePage = await office.newPage();
  await arrangeALoad(officePage);

  const driver = uniqueAccount('driver');
  const link = await inviteTheDriver(officePage, driver.email);

  const laptop = await browser.newContext();
  const page = await laptop.newPage();
  await signUp(page, driver.email, driver.name);
  await expect(page).toHaveURL(/\/onboarding$/);

  await page.goto(new URL(link).pathname);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });

  // Their own menu, and nothing of the office's.
  const menu = page.getByRole('navigation', { name: 'Main' }).last();
  for (const section of ['Today', 'Loads', 'Pay', 'Settings']) {
    await expect(menu.getByRole('link', { name: section })).toBeVisible();
  }
  await expect(menu.getByRole('link', { name: 'Dispatch' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Billing' })).toHaveCount(0);

  // The load the office dispatched, with its one next step.
  const yourLoad = page.getByRole('region', { name: 'Your load' });
  await expect(yourLoad.getByText('Memphis Rail Yard').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: "I've arrived" }).click();
  // Showing at once, before the worker has put it on the stop.
  await expect(page.getByRole('button', { name: 'Loaded and leaving' })).toBeVisible({ timeout: 30_000 });

  // The load page: stops, and the papers panel to send from.
  await page.getByRole('link', { name: 'Open the load' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('region', { name: 'Stops' })).toContainText('Memphis Rail Yard');
  // A paper from a laptop: two photos become one PDF, the same as the app's.
  const papers = page.getByRole('region', { name: 'Papers' });
  await papers.getByLabel('What it is').selectOption('bol');
  await papers.getByLabel('File').setInputFiles([pageJpeg(), pageJpeg()]);
  await papers.getByRole('button', { name: 'Send' }).click();
  await expect(papers.getByText('Bill of lading sent')).toBeVisible({ timeout: 30_000 });
  await expect(papers.getByText(/the office is taking it in|^Sent /).first()).toBeVisible();
  // No rate, no customer: the driver's screens never carry money from the load.
  await expect(page.getByText('Linehaul')).toHaveCount(0);

  await page.goto('/settings');
  await expect(page.getByText(`Signed in as ${driver.email}`)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your papers' })).toBeVisible();

  // An office screen is not there for them, typed or not.
  // The office shell streams behind a loading screen, so the answer arrives as
  // the not-found page rather than as a 404 status — as it does for a
  // dispatcher who types /billing.
  for (const path of ['/billing', '/dispatch', '/settings/team', '/search?q=104']) {
    await page.goto(path);
    await expect(page.getByText('This page could not be found.'), path).toBeVisible();
  }

  await office.close();
  await laptop.close();
});
