import { expect, test } from '@playwright/test';
import { signUp, uniqueAccount } from './support/accounts';

/**
 * Phase 2, "done when": Playwright covers the setup wizard.
 *
 * docs/spec/flows.md, 1. Signup and setup: an owner goes from the website to a
 * working company, and "every step after the company details can be skipped
 * and finished later from Today".
 *
 * So the two things worth proving are that the whole way through works, and
 * that skipping works and leaves a checklist rather than a hole.
 */
test('an owner walks every step of the wizard and lands on Today', async ({
  page,
}) => {
  const owner = uniqueAccount('wizard');
  await signUp(page, owner.email, owner.name);

  // Step 1: the carrier.
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Carrier name').fill(`Wizard Freight ${owner.tag}`);
  await page.getByRole('button', { name: 'Next: your fleet' }).click();

  // Step 2: the fleet.
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);
  await expect(page.getByRole('region', { name: 'Import a spreadsheet' })).toBeVisible();
  await page.getByRole('link', { name: 'Next: customers' }).click();

  // Step 3: the customers.
  await expect(page).toHaveURL(/\/onboarding\/customers$/);
  await page.getByRole('link', { name: 'Next: your team' }).click();

  // Step 4: the team.
  await expect(page).toHaveURL(/\/onboarding\/team$/);
  await expect(page.getByLabel('Email to invite')).toBeVisible();
  await page.getByRole('link', { name: 'Go to Today' }).click();

  await expect(page).toHaveURL(/\/today$/);
});

test('a carrier that skipped every step is told what is left, and can finish it later', async ({
  page,
}) => {
  const owner = uniqueAccount('skipper');
  await signUp(page, owner.email, owner.name);

  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Carrier name').fill(`Skipper Freight ${owner.tag}`);
  await page.getByRole('button', { name: 'Next: your fleet' }).click();

  await expect(page).toHaveURL(/\/onboarding\/fleet$/);
  await page.getByRole('link', { name: 'Skip the rest of setup' }).click();

  // Today keeps the checklist the flow promises: three things, none of them
  // done, each one a way back into the step that was skipped.
  await expect(page).toHaveURL(/\/today$/);
  const checklist = page.getByRole('region', { name: 'Finish setting up' });
  await expect(checklist).toContainText('Add your trucks and drivers');
  await expect(checklist).toContainText('Add the brokers you haul for');
  await expect(checklist).toContainText('Invite your dispatcher');

  // And it is a way back, not a reminder.
  await checklist.getByRole('link', { name: 'Do it' }).first().click();
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);
});

test('setup is not somewhere a signed-out visitor can wander into', async ({ page }) => {
  await page.goto('/onboarding/fleet');
  await expect(page).toHaveURL(/\/login\?next=%2Fonboarding%2Ffleet$/);
});

/**
 * The half of step three that was never built.
 *
 * The spec reads "Upload a spreadsheet of trucks and drivers, or type a few
 * rows", and only the spreadsheet existed. A carrier with five trucks does
 * not keep a spreadsheet of them, so the first screen after naming their
 * company had nothing on it they could use.
 *
 * Found by the owner, on the live site, on the evening it went up.
 */
test('an owner types in a driver and a truck during setup', async ({ page }) => {
  const owner = uniqueAccount('byhand');
  await signUp(page, owner.email, owner.name);

  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Carrier name').fill(`By Hand Freight ${owner.tag}`);
  await page.getByRole('button', { name: 'Next: your fleet' }).click();
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);

  const sofar = page.getByRole('region', { name: 'Your fleet so far' });
  await expect(sofar).toContainText('Nothing added yet');

  // A driver.
  await page.getByLabel('Driver name').fill('Luis Ortega');
  await page.getByLabel('Phone').fill('(214) 555-0142');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(sofar).toContainText('Luis Ortega');

  // The form clears and stays put, because somebody setting up has more to
  // add. Going to the driver's own page, which is right everywhere else,
  // would throw them out of the wizard after the first one.
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);
  await expect(page.getByLabel('Driver name')).toHaveValue('');

  // A second one, to prove the first was not a one-off.
  await page.getByLabel('Driver name').fill('Dana Whitfield');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(sofar).toContainText('Dana Whitfield');

  // And a truck, which can be owned by a driver added a moment ago.
  await page.getByLabel('Unit number').fill('104');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(sofar).toContainText('104');

  // The spreadsheet half is still there for somebody who has one.
  await expect(page.getByRole('region', { name: 'Import a spreadsheet' })).toBeVisible();

  await page.getByRole('link', { name: 'Next: customers' }).click();
  await expect(page).toHaveURL(/\/onboarding\/customers$/);
});

/**
 * The forms are borrowed from Fleet, and two things about them are wrong when
 * they are standing in a wizard rather than on their own page.
 */
test('the borrowed forms do not walk an owner out of setup', async ({ page }) => {
  const owner = uniqueAccount('noexit');
  await signUp(page, owner.email, owner.name);
  await page.getByLabel('Carrier name').fill(`No Exit Freight ${owner.tag}`);
  await page.getByRole('button', { name: 'Next: your fleet' }).click();
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);

  // Cancel on the Fleet screens goes back to Fleet. Here there is nothing to
  // go back to, and following it would drop somebody out of setup into an app
  // they have not finished setting up.
  await expect(page.getByRole('link', { name: 'Cancel' })).toHaveCount(0);

  // One primary button, and it is the step forward (CLAUDE.md rule 7). The
  // two add buttons are real actions but they are not what this screen is
  // for; somebody with no trucks to type in should still see the way on.
  await expect(page.getByRole('link', { name: 'Next: customers' })).toBeVisible();
});

/**
 * Found by the owner on the live site, 22 December 2026: a driver typed in
 * during setup could not be given the app. The form had no email, and the
 * team step's invite made a second driver instead of linking the first.
 */
test('drivers typed in during setup get the app, and the team step invites the same driver', async ({
  page,
}) => {
  const owner = uniqueAccount('appinvite');
  await signUp(page, owner.email, owner.name);
  await page.getByLabel('Carrier name').fill(`App Invite Freight ${owner.tag}`);
  await page.getByRole('button', { name: 'Next: your fleet' }).click();
  await expect(page).toHaveURL(/\/onboarding\/fleet$/);

  // One driver with an email: the invite goes with them.
  const luisEmail = `luis-${owner.tag}@invite.test`;
  await page.getByLabel('Driver name').fill('Luis Ortega');
  await page.getByLabel('Email for the driver app').fill(luisEmail);
  await page.getByRole('button', { name: 'Add driver' }).click();
  // No Resend key where the tests run, so the link is ready to copy, not sent.
  await expect(page.getByText(`Copy the driver app link for ${luisEmail}`)).toBeVisible();
  await expect(page.getByLabel('Email for the driver app')).toHaveValue('');

  // One without: invited later, from the team step.
  await page.getByLabel('Driver name').fill('Dana Whitfield');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page.getByRole('region', { name: 'Your fleet so far' })).toContainText('Dana Whitfield');

  await page.getByRole('link', { name: 'Next: customers' }).click();
  await page.getByRole('link', { name: 'Next: your team' }).click();
  await expect(page).toHaveURL(/\/onboarding\/team$/);

  await page.getByLabel('Role').selectOption('driver');
  const which = page.getByLabel('Which driver');
  // Luis already has a link out; Dana is the one still waiting.
  await expect(which.locator('option')).toHaveText(['Dana Whitfield', 'Someone new (adds a driver to Fleet)']);

  const danaEmail = `dana-${owner.tag}@invite.test`;
  await page.getByLabel('Email to invite').fill(danaEmail);
  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText(`Copy the link for ${danaEmail} below`)).toBeVisible();
  await expect(page.getByText(danaEmail).last()).toBeVisible();
});
