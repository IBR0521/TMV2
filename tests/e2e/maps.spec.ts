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

  // On the map already: no waiting for the geocoder, which would miss it. The
  // search found it, so it says so, not "Placed by hand".
  await expect(page.getByText('On the map', { exact: true })).toBeVisible();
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

/**
 * The same suggestions on New load (owner, 21 December 2026): a stop's
 * address is picked from the list, which fills its name and time zone and
 * puts the new dock on the map straight away.
 */
test('a stop on New load is picked from the suggestions and its dock is on the map', async ({ page }) => {
  await offline(page);
  await createCarrier(page, 'Picked Freight');
  await page.goto('/loads/new');

  await page.getByLabel('Customer', { exact: true }).selectOption('new');
  await page.getByLabel('Customer name').fill('Woodstock Run');
  await page.getByLabel('Rate', { exact: true }).fill('900.00');

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByRole('combobox', { name: 'Stop address' }).fill('Costco Woodstock');
  await page.getByRole('option', { name: /Costco/ }).click();

  await expect(page.getByLabel('Stop name')).toHaveValue('Costco');
  await expect(page.getByRole('combobox', { name: 'Stop address' })).toHaveValue(
    '113 Lincoln Street, Woodstock, GA 30188',
  );
  await expect(page.getByLabel('Stop time zone')).toHaveValue('America/New_York');
  await expect(page.getByText('Picked from the list: it goes on the map where the list found it.')).toBeVisible();
  await page.getByRole('button', { name: 'Add pickup' }).click();

  await page.getByLabel('Stop place').selectOption('new');
  await page.getByLabel('Stop name').fill('Store 1615');
  await page.getByRole('combobox', { name: 'Stop address' }).fill('215 World Commerce Pkwy, St. Augustine, FL 32092');
  await page.getByLabel('Stop name').click();
  await page.getByRole('button', { name: 'Add delivery' }).click();

  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // The picked dock is on the map already, where the list found it.
  await page.goto('/customers/facilities');
  await page.getByRole('link', { name: 'Costco' }).first().click();
  await expect(page.getByText('34.1199, -84.5152')).toBeVisible();
});
