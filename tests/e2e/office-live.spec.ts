import { expect, test } from '@playwright/test';
import { adminDb } from '../support/supabase';
import { arrangeALoad } from './support/driver';

/**
 * The office sees what the driver did without reloading.
 *
 * Found by the owner on the live site, 22 December 2026: a driver tapped
 * Arrived, it reached the database, and the load page went on showing the old
 * state until somebody pressed reload. Office screens now follow the
 * company's events over Realtime (app/(office)/_live/office-live.tsx).
 *
 * The arrival is written straight onto the stop here, the way the worker
 * writes it when it applies the driver's tap; the trigger on the stop writes
 * the event, and the open page must catch up on its own.
 */
test('an arrival shows on the open load page without a reload', async ({ page }) => {
  await arrangeALoad(page);
  const admin = adminDb();

  const { data: company } = await admin
    .from('companies')
    .select('id')
    .like('name', 'Driver Freight %')
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
  const { data: load } = await admin
    .from('loads')
    .select('id')
    .eq('company_id', company!.id)
    .single();
  const { data: stop } = await admin
    .from('load_stops')
    .select('id')
    .eq('load_id', load!.id)
    .order('seq', { ascending: true })
    .limit(1)
    .single();

  await page.goto(`/loads/${load!.id}`);
  const arrived = page.getByText(/Arrived \S/);
  await expect(arrived).toHaveCount(0);

  // A mark on the window: a reload would wipe it.
  await page.evaluate(() => {
    (window as unknown as { stillHere: boolean }).stillHere = true;
  });
  // Let the subscription settle before anything happens behind it.
  await page.waitForTimeout(2_000);

  const { error } = await admin
    .from('load_stops')
    .update({ arrived_at: new Date().toISOString() })
    .eq('id', stop!.id);
  expect(error).toBeNull();

  await expect(arrived.first()).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
});
