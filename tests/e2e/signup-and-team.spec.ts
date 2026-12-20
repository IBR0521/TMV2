import { expect, test } from '@playwright/test';
import { createCarrier, PASSWORD, signUp, uniqueAccount } from './support/accounts';

/**
 * Phase 1, "done when": an owner signs up, invites a dispatcher, and the
 * dispatcher sees exactly 5 menu sections.
 */
test('an owner signs up, invites a dispatcher, and the dispatcher sees five sections', async ({
  browser,
}) => {
  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();

  await createCarrier(ownerPage);

  // The owner sees all nine sections plus Settings (src/ui/navigation.ts).
  const ownerMenu = ownerPage.getByRole('navigation', { name: 'Main' });
  await expect(ownerMenu.getByRole('link')).toHaveCount(10);

  const dispatcher = uniqueAccount('dispatcher');

  await ownerPage.goto('/settings/team');
  await ownerPage.getByLabel('Email to invite').fill(dispatcher.email);
  await ownerPage.getByLabel('Role').selectOption('dispatcher');
  await ownerPage.getByRole('button', { name: 'Invite' }).click();

  // The invitation link is shown in its row, so it can be copied by hand too.
  const row = ownerPage.getByText(/\/join\//).first();
  await expect(row).toBeVisible();
  const inviteUrl = (await row.innerText()).split(' · ').pop()!.trim();
  expect(inviteUrl).toContain('/join/');

  // A second browser, so the dispatcher is genuinely a different session.
  const dispatcherContext = await browser.newContext();
  const dispatcherPage = await dispatcherContext.newPage();

  // The way a person really does it: open the link, have no account yet,
  // create one from there. Sign-up used to forget the invitation at this
  // point and walk them into setting up a carrier of their own.
  const invitePath = new URL(inviteUrl).pathname;
  await dispatcherPage.goto(invitePath);
  await dispatcherPage.getByRole('link', { name: 'Create an account' }).click();
  await expect(dispatcherPage.getByText('Once your account exists you go')).toBeVisible();
  await dispatcherPage.getByLabel('Your name').fill(dispatcher.name);
  await dispatcherPage.getByLabel('Email').fill(dispatcher.email);
  await dispatcherPage.getByLabel('Password').fill(PASSWORD);
  await dispatcherPage.getByRole('button', { name: 'Create account' }).click();

  await expect(dispatcherPage).toHaveURL(new RegExp(`${invitePath}$`));
  await dispatcherPage.getByRole('button', { name: 'Accept invitation' }).click();

  await expect(dispatcherPage).toHaveURL(/\/today$/);
  const dispatcherMenu = dispatcherPage.getByRole('navigation', { name: 'Main' });
  await expect(dispatcherMenu.getByRole('link')).toHaveCount(6);
  await expect(dispatcherMenu).toContainText('Dispatch');
  await expect(dispatcherMenu).not.toContainText('Billing');

  // A hidden section is not reachable by typing its URL either. It shows
  // "not found", never "not allowed", which would say it exists. The status
  // code is 200, not 404: the office's loading screen means the page starts
  // streaming before the section check runs, and Next then marks it noindex
  // instead. What matters is that nothing of Billing is sent.
  await dispatcherPage.goto('/billing');
  await expect(dispatcherPage.getByText('This page could not be found.')).toBeVisible();
  await expect(dispatcherPage.getByRole('region', { name: 'Invoices' })).toHaveCount(0);

  await ownerContext.close();
  await dispatcherContext.close();
});

test('a signed-out visitor is sent to sign in', async ({ page }) => {
  await page.goto('/today');
  await expect(page).toHaveURL(/\/login\?next=%2Ftoday$/);
});

test('an account with no carrier is sent to set one up', async ({ page }) => {
  const person = uniqueAccount('nobody');
  await signUp(page, person.email, person.name);
  await expect(page).toHaveURL(/\/onboarding$/);
  expect(PASSWORD.length).toBeGreaterThan(8);
});

/**
 * The redirect loop the first real person hit on the live site.
 *
 * Somebody who has just confirmed their account is signed in and has no
 * carrier. getContext() returns null for them — the same as for a stranger —
 * and the office sent both to /login. The proxy then saw their session and
 * forwarded them to /today, which had no context either. Twenty bounces and
 * the browser gave up.
 *
 * They had done nothing wrong. Having no carrier is the normal state of
 * somebody who has just signed up.
 */
test('somebody with an account and no carrier lands on setup, not in a loop', async ({ page }) => {
  const person = uniqueAccount('loop');
  await signUp(page, person.email, person.name);
  await expect(page).toHaveURL(/\/onboarding$/);

  // The test above stops here, which is why this was never caught: signing up
  // lands on setup by itself and nothing asks for an office page. Typing one
  // in is what a person does after clicking a link in an email.
  await page.goto('/today');
  await expect(page).toHaveURL(/\/onboarding$/);

  // And the other direction. The proxy sends a signed-in person away from
  // /login, so wherever it sends them has to be somewhere they can be.
  await page.goto('/login');
  await expect(page).toHaveURL(/\/onboarding$/);

  await page.goto('/search?q=anything');
  await expect(page).toHaveURL(/\/onboarding$/);
});
