import { expect, test } from '@playwright/test';
import { adminDb } from '../support/supabase';
import { createCarrier } from './support/accounts';

/**
 * When the worker stops, every office screen says so.
 *
 * On the live site the worker ran on a laptop, and when the laptop slept the
 * only sign was a document stuck at "Reading it now" (owner's walkthrough,
 * 20 December 2026). The worker stamps worker_heartbeat every minute; here the
 * stamp is made an hour old, the way it would be after an hour of sleep.
 *
 * The worker this suite runs keeps stamping, so the stamp is aged again on
 * each try until the page has been drawn from an old one; afterwards it is
 * put back, so no later test sees a banner it did not ask for.
 */
test('a paused worker shows on every office screen, and a running one does not', async ({
  page,
}) => {
  await createCarrier(page, 'Paused Freight');
  const admin = adminDb();
  const stamp = (at: Date) =>
    admin.from('worker_heartbeat').upsert({ id: true, seen_at: at.toISOString() });

  const banner = page.getByText('Automatic steps are paused');

  try {
    await expect(async () => {
      await stamp(new Date(Date.now() - 60 * 60_000));
      await page.goto('/today');
      await expect(banner).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });

    await expect(page.getByText(/Nothing has run by itself for 1 hour\./)).toBeVisible();
    await expect(page.getByText(/Loads can still be typed in\./)).toBeVisible();
  } finally {
    await stamp(new Date());
  }

  await page.goto('/today');
  await expect(banner).toHaveCount(0);
});
