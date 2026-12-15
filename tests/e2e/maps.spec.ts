import { expect, test, type Page } from '@playwright/test';
import { createCarrier } from './support/accounts';

/**
 * Maps (owner's request, 15 December 2026): a warehouse the Census geocoder
 * cannot find is picked from suggestions and lands on the map, and Dispatch
 * shows where the trucks are.
 *
 * Neither outside service is reached from the test: the address search answers
 * from a fixture, and map tiles are refused, so the test proves TruckMates'
 * part and does not depend on someone else's server being up.
 */

/** What Photon answers for "Costco Woodstock", trimmed. */
const PHOTON_COSTCO = {
  features: [
    {
      geometry: { coordinates: [-84.5152188, 34.1198727] },
      properties: {
        name: 'Costco',
        housenumber: '113',
        street: 'Lincoln Street',
        city: 'Woodstock',
        state: 'Georgia',
        postcode: '30188',
        countrycode: 'US',
        osm_key: 'shop',
      },
    },
  ],
};

async function offline(page: Page): Promise<void> {
  await page.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({ json: PHOTON_COSTCO }),
  );
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
}

test('a warehouse picked from the suggestions is on the map at once', async ({ page }) => {
  await offline(page);
  await createCarrier(page, 'Map Freight');

  await page.goto('/customers/facilities/new');
  await page.getByRole('combobox', { name: 'Address' }).fill('Costco Woodstock');
  await page.getByRole('option', { name: /Costco/ }).click();

  // Picking fills what the place knows: the name, and Georgia's clock.
  await expect(page.getByLabel('Facility name')).toHaveValue('Costco');
  await expect(page.getByRole('combobox', { name: 'Address' })).toHaveValue(
    '113 Lincoln Street, Woodstock, GA 30188',
  );
  await expect(page.getByRole('combobox', { name: 'Time zone' })).toHaveValue('America/New_York');

  await page.getByRole('button', { name: 'Add facility' }).click();
  await expect(page).toHaveURL(/\/customers\/facilities\/[0-9a-f-]{36}$/);

  // On the map already: no waiting for the geocoder, which would miss it.
  await expect(page.getByText('Placed by hand')).toBeVisible();
  await expect(page.getByText('34.1199, -84.5152')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Where this facility is' })).toBeVisible();
});

test('Dispatch switches between the week board and the map of trucks', async ({ page }) => {
  await offline(page);
  await createCarrier(page, 'Map Board');

  await page.goto('/dispatch');
  await page.getByRole('link', { name: 'Map' }).click();
  await expect(page).toHaveURL(/\/dispatch\?view=map$/);

  await expect(page.getByRole('region', { name: 'Where the trucks are' })).toBeVisible();
  await expect(page.getByText('from the driver app')).toBeVisible();

  await page.getByRole('link', { name: 'Week board' }).click();
  await expect(page).toHaveURL(/\/dispatch$/);
});
