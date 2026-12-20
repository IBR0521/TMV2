import { expect, test } from '@playwright/test';
import { adminDb } from '../support/supabase';
import { PASSWORD, uniqueAccount } from './support/accounts';

/**
 * Every email link lands on /auth/confirm, which signs the person in and
 * sends them where they were going. Before it existed a confirmation link
 * left people signed out on the home page, and an invitation was lost on the
 * way (live site, 20 December 2026).
 *
 * Locally, accounts need no confirming, so these make the link the way the
 * Auth server does and open it.
 */
test('a link from an email signs the person in and keeps where they were going', async ({ page }) => {
  const person = uniqueAccount('linked');
  const admin = adminDb();

  const { error: created } = await admin.auth.admin.createUser({
    email: person.email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { name: person.name },
  });
  expect(created).toBeNull();

  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: person.email });
  expect(error).toBeNull();
  const tokenHash = data.properties!.hashed_token;

  await page.goto(`/auth/confirm?token_hash=${tokenHash}&type=magiclink&next=${encodeURIComponent('/onboarding')}`);
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Carrier name')).toBeVisible();

  // The same link a second time has done its job.
  await page.context().clearCookies();
  await page.goto(`/auth/confirm?token_hash=${tokenHash}&type=magiclink`);
  await expect(page).toHaveURL(/\/login\?link=expired$/);
  await expect(page.getByText('That link has expired')).toBeVisible();
});

test('a confirmation opened in another browser says the account is ready and keeps the invitation', async ({ page }) => {
  const invite = '/join/0123456789abcdef0123456789abcdef';

  // A code that this browser cannot use: what opening the email on a phone
  // after signing up on a laptop looks like.
  await page.goto(`/auth/confirm?code=not-from-this-browser&next=${encodeURIComponent(invite)}`);
  await expect(page).toHaveURL(/\/login\?link=confirmed&next=%2Fjoin%2F/);
  await expect(page.getByText('Sign in to carry on to the invitation.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'No account yet? Create one' })).toBeVisible();
});

test('an expired link says so, and a reset link sends the person back for a new one', async ({ page }) => {
  await page.goto('/auth/confirm?error=access_denied&error_code=otp_expired');
  await expect(page).toHaveURL(/\/login\?link=expired$/);

  await page.goto(`/auth/confirm?code=old&next=${encodeURIComponent('/reset-password')}`);
  await expect(page).toHaveURL(/\/forgot-password\?link=expired$/);
  await expect(page.getByText('Ask for a new one below.')).toBeVisible();
});

test('a link never sends anyone off the site', async ({ page }) => {
  await page.goto(`/auth/confirm?code=x&next=${encodeURIComponent('//evil.example')}`);
  await expect(page).toHaveURL(/\/login\?link=confirmed$/);
});
