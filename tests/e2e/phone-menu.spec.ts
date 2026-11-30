import { expect, test } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * The office on a phone.
 *
 * The menu is a sidebar beside the page from 780px up and a drawer under a
 * bar below it (design/KIT.md, "The shell, at two widths"). What this holds
 * on to is the part somebody would break by accident: that the page itself
 * starts near the top of a phone screen rather than under ten menu rows, and
 * that the drawer gets out of the way once it has been used.
 */
test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 } });

  test('the menu is a drawer, and the page starts at the top', async ({ page }) => {
    await createCarrier(page, 'Phone Freight');
    await expect(page).toHaveURL(/\/today$/);

    // The bar, not the menu: the heading is on the first screenful.
    const heading = page.getByRole('heading', { name: 'Today', level: 1 });
    await expect(heading).toBeVisible();

    const box = await heading.boundingBox();
    expect(box?.y ?? 9_999).toBeLessThan(200);

    // The sidebar is not rendered at this width; the bar is.
    await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();

    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('link', { name: 'Billing' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();

    // Following a link navigates and takes the drawer with it.
    await page.getByRole('link', { name: 'Billing' }).click();
    await expect(page).toHaveURL(/\/billing$/);
    await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Driver pay' })).toBeHidden();

    // Nothing is wider than the phone.
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(wide).toBe(false);
  });
});
