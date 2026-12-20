import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * Archived means gone from the lists, and there is a way back.
 *
 * On the live site an archived driver vanished from Fleet and nowhere else,
 * trucks had no Archive at all, and nothing could be undone or deleted
 * (owner's walkthrough, 20 December 2026). A truck goes through all of it
 * here: archived, found at the bottom of its list, restored, archived again
 * and, never having been used, deleted by the owner.
 */
test('a truck is archived, restored and, never used, deleted', async ({ page }) => {
  await createCarrier(page, 'Archive Freight');

  await page.goto('/fleet/units/new');
  await page.getByLabel('Unit number').fill('771');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(page).toHaveURL(/\/fleet\/units\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: 'Archive, keeping the history' }).click();
  await expect(page).toHaveURL(/\/fleet\/units$/, { timeout: 30_000 });

  const archived = page.getByRole('region', { name: 'Archived trucks' });
  await expect(archived.getByText('Unit 771')).toBeVisible();

  await archived.getByRole('button', { name: 'Restore Unit 771' }).click();
  await expect(archived).toBeHidden({ timeout: 30_000 });

  await page.getByRole('link', { name: /771/ }).first().click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: 'Archive, keeping the history' }).click();
  await expect(page).toHaveURL(/\/fleet\/units$/, { timeout: 30_000 });

  await archived.getByRole('button', { name: 'Delete Unit 771' }).click();
  await archived.getByRole('button', { name: 'Delete Unit 771 for good' }).click();
  await expect(archived).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('771')).toHaveCount(0);
});
