import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * Settings → Automation (CLAUDE.md rule 4): each rule set to do the step,
 * suggest it, or off. The page said "not available yet" on the live site.
 */
test('the owner sets what TruckMates does by itself, and it stays set', async ({ page }) => {
  await createCarrier(page, 'Rules Freight');

  await page.goto('/settings');
  await page.getByRole('link', { name: 'Open' }).nth(2).click();
  await expect(page).toHaveURL(/\/settings\/automation$/);

  const rules = page.getByRole('region', { name: 'Rules' });
  const invoicing = rules.getByLabel('Invoicing');
  const detention = rules.getByLabel('Detention');

  // A rule that can do the step itself has three choices; one that can only
  // suggest has on and off.
  await expect(invoicing.locator('option')).toHaveText([
    'Do it automatically',
    'Suggest it on Today',
    'Off',
  ]);
  await expect(detention.locator('option')).toHaveText(['Suggest it on Today', 'Off']);
  await expect(detention).toHaveValue('suggest');

  await detention.selectOption('off');
  await expect(detention).toBeEnabled({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole('region', { name: 'Rules' }).getByLabel('Detention')).toHaveValue('off');
});
