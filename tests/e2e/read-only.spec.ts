import { expect, test } from '@playwright/test';
import { adminDb } from '../support/supabase';
import { createCarrier } from './support/accounts';

/**
 * A trial that has run out (docs/build-plan.md, phase 8 item 11: "Trial,
 * grace banner and read-only mode").
 *
 * Two promises are tested here, and they are the ones in the terms: the
 * carrier is told plainly what has happened and what to do about it, and they
 * can still read and export everything. A company locked out of its own
 * invoices is a company that will never pay the bill.
 */
test('a trial that has ended says so, stops writes, and still exports', async ({ page }) => {
  const ownerEmail = await createCarrier(page, 'Expired Freight');

  const admin = adminDb();
  const { data: owner } = await admin
    .from('users')
    .select('id')
    .eq('email', ownerEmail)
    .single();
  const { data: membership } = await admin
    .from('memberships')
    .select('company_id')
    .eq('user_id', owner!.id)
    .single();

  const companyId = membership!.company_id;

  // Yesterday, so the trial is over however long the test took to get here.
  // And an ordinary trial: in a fresh database the first ten carriers are
  // founding carriers, whose banner speaks of their six months instead.
  await admin
    .from('subscriptions')
    .update({ plan: 'starter', trial_ends_at: new Date(Date.now() - 86_400_000).toISOString() })
    .eq('company_id', companyId);

  await page.goto('/today');

  // 1. It says so, across the top of the screen, with the way out of it.
  const banner = page.getByText(/your trial has ended, so truckmates is read-only/i).first();
  await expect(banner).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings → Plan' })).toBeVisible();

  // 2. A write is refused, in the same words.
  await page.getByRole('button', { name: 'Send test event' }).click();
  await expect(page.getByText(/read-only/i).nth(1)).toBeVisible();

  const { count } = await admin
    .from('automation_test_pings')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId);
  expect(count ?? 0).toBe(0);

  // 3. Reading still works, and so does the way out with your data.
  await page.goto('/settings/import');
  await page.getByRole('button', { name: 'Download' }).click();
  await expect(page.getByText(/nothing in that window|transactions? in truckmates/i)).toBeVisible();
});
