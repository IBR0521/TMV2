import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * Light or dark. With no pick the screen follows the computer; a pick in
 * Settings overrides it at once, survives a reload, and "Match my computer"
 * hands it back. The owner's decision, 14 December 2026.
 */
test('the screen follows the computer until a pick in Settings overrides it', async ({ page }) => {
  await createCarrier(page, 'Appearance Freight');
  const html = page.locator('html');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/settings');
  await expect(html).toHaveAttribute('data-theme', 'light');

  const appearance = page.getByRole('region', { name: 'Appearance' });
  const colours = appearance.getByLabel('Colours');
  await expect(colours).toHaveValue('system');

  // The computer turns dark at sunset; the page turns with it.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');

  // A pick wins over the computer, straight away and after a reload.
  await colours.selectOption('light');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(colours).toHaveValue('light');

  // And it holds on every other screen.
  await page.goto('/loads');
  await expect(html).toHaveAttribute('data-theme', 'light');

  await page.goto('/settings');
  await colours.selectOption('system');
  await expect(html).toHaveAttribute('data-theme', 'dark');
});
