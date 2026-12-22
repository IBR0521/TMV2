import { expect, test } from '@playwright/test';

/**
 * The public site (docs/build-plan.md, phase 8 item 10).
 *
 * A visitor who has never heard of TruckMates should be able to find out what
 * it does and what it will do with their data, and then sign up — without an
 * account and without a sales call. That walk is the test.
 *
 * No price is shown anywhere on it (owner's decision, 15 December 2026):
 * billing stays built behind Settings → Plan, and /pricing goes home.
 */
test('a visitor reads what it does and starts a trial, with no price on the way', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: /the whole job, in one place/i }),
  ).toBeVisible();
  await expect(page.getByText('14 days free').first()).toBeVisible();

  // No price, no pricing link, in the page or its menus. (The dollar amounts
  // inside the product pictures are loads and invoices, not what it costs.)
  await expect(page.getByText(/a month|pricing/i)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /pric/i })).toHaveCount(0);

  // The 45-second explainer opens over the page and closes again.
  await page.getByRole('button', { name: 'Watch it in 45 seconds' }).click();
  const video = page.getByRole('dialog', { name: 'TruckMates in 45 seconds' });
  await expect(video).toBeVisible();
  await video.getByRole('button', { name: 'Close' }).click();
  await expect(video).toBeHidden();

  await page.getByRole('link', { name: 'How it works' }).first().click();
  await expect(page).toHaveURL(/\/#how$/);

  await page.getByRole('link', { name: 'Start free' }).first().click();
  await expect(page).toHaveURL(/\/signup$/);
});

test('an old link to the price page lands on the home page', async ({ page }) => {
  await page.goto('/pricing');
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole('heading', { name: /the whole job, in one place/i }),
  ).toBeVisible();
});

test('the terms and the privacy notice are one click from any page', async ({ page }) => {
  await page.goto('/');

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

/**
 * Found before the first carriers: the site had no robots.txt, no sitemap and
 * nothing for a link preview, so a link pasted into a trucking group showed
 * as bare text and search engines had to guess what to read.
 */
test('search engines and link previews get what they need', async ({ page, request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  const rules = await robots.text();
  expect(rules).toMatch(/Allow: \//);
  expect(rules).toMatch(/Sitemap: .*\/sitemap\.xml/);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).toMatch(/<loc>[^<]*\/signup<\/loc>/);

  await page.goto('/');
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toMatch(/\/og\.png$/);
  expect(await page.locator('meta[property="og:title"]').getAttribute('content')).toContain('TruckMates');
  expect(await page.locator('meta[name="twitter:card"]').getAttribute('content')).toBe('summary_large_image');

  const picture = await request.get(new URL(image!).pathname);
  expect(picture.ok()).toBe(true);
  expect(picture.headers()['content-type']).toBe('image/png');
});
