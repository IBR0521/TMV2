import { expect, test } from '@playwright/test';

/**
 * The public site (docs/build-plan.md, phase 8 item 10).
 *
 * A visitor who has never heard of TruckMates should be able to find out what
 * it does, what it costs and what it will do with their data, and then sign
 * up — without an account and without a sales call. That walk is the test.
 */
test('a visitor reads what it does, what it costs, and starts a trial', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: /the whole job, in one place/i }),
  ).toBeVisible();

  // The price is on the landing page, not hidden behind a form.
  await expect(page.getByText('$99 a month').first()).toBeVisible();

  await page.getByRole('link', { name: 'See the price' }).click();
  await expect(page).toHaveURL(/\/pricing$/);

  // The published table, worked out rather than "from $99".
  await expect(page.getByRole('cell', { name: '$135' })).toBeVisible();
  await expect(page.getByText('14 days').first()).toBeVisible();

  await page.getByRole('link', { name: 'Start free' }).first().click();
  await expect(page).toHaveURL(/\/signup$/);
});

test('the terms and the privacy notice are one click from any page', async ({ page }) => {
  await page.goto('/pricing');

  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  // Every company that touches a carrier's data is named.
  await expect(page.getByText('Supabase')).toBeVisible();
  await expect(page.getByText('Anthropic', { exact: true })).toBeVisible();

  await page.getByRole('contentinfo').getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { name: 'Terms of service' })).toBeVisible();
});

test('the root is the landing page now, not a redirect to sign in', async ({ page }) => {
  const landed = await page.goto('/');
  expect(landed?.status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
});
