import { expect, type Page } from '@playwright/test';
import { createCarrier } from './accounts';
import { CLEAN, rateConPdf } from './rate-con';

/**
 * Getting to the point where a driver has a load on their phone.
 *
 * Six screens of office work that two driver tests both need, so it lives
 * here rather than in either of them. The load comes from a rate con because
 * that is the shortest route to a real one with two stops and two facilities,
 * and it is how a carrier actually gets a load.
 */
export async function arrangeALoad(page: Page): Promise<{ driverName: string }> {
  await createCarrier(page, 'Driver Freight');

  const driverName = 'Dee Baker';

  await page.goto('/fleet/drivers/new');
  await page.getByLabel('Driver name').fill(driverName);
  await page.getByLabel('Home location').fill('Memphis, TN');
  await page.getByRole('button', { name: 'Add driver' }).click();
  await expect(page.getByText(driverName).first()).toBeVisible();

  await page.goto('/fleet/units/new');
  await page.getByLabel('Unit number').fill('104');
  await page.getByRole('button', { name: 'Add truck' }).click();
  await expect(page.getByText('104').first()).toBeVisible();

  // A real load, from a rate con: two stops, two facilities, booked.
  await page.goto('/loads/new');
  await page.getByLabel('Rate confirmation').setInputFiles(rateConPdf(CLEAN));
  await page.getByRole('button', { name: 'Read it' }).click();
  await expect(page.getByText('What the rate con says', { exact: false })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Save as booked' }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // Out it goes.
  await page.goto('/dispatch');
  await page.getByRole('button', { name: 'Assign', exact: true }).first().click();
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: driverName });
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: 'Unit 104' });
  await page.getByRole('button', { name: 'Assign and dispatch' }).click();

  // The board shows blocks, not statuses, so the load leaving the "needs a
  // driver" list is what says it went out.
  await expect(page.getByText('Every load has a driver')).toBeVisible({ timeout: 30_000 });

  return { driverName };
}

/** The invitation from the driver's own page is what links a login to a driver row. */
export async function inviteTheDriver(page: Page, email: string): Promise<string> {
  await page.goto('/fleet');
  await page.getByRole('link', { name: 'Dee Baker' }).first().click();

  await page.getByLabel('Their email').fill(email);
  await page.getByRole('button', { name: 'Invite to the app' }).click();

  const row = page.getByRole('region', { name: 'Driver app' });
  await expect(row).toContainText(email, { timeout: 30_000 });

  // textContent runs the row's words together, the "Copy link" button
  // included, so the token is matched by its own shape: 43 url-safe
  // characters, as team.ts makes it.
  const text = (await row.textContent()) ?? '';
  const link = text.match(/https?:\/\/\S+?\/join\/[A-Za-z0-9_-]{43}/)?.[0];
  if (link === undefined) throw new Error(`no invitation link in: ${text}`);

  return link;
}

// The office sets a load up, a second browser drives it, and a worker applies
// the result: more steps than any other test here, and worth the minutes.

/**
 * A page of paperwork, as the camera would hand it over.
 *
 * Only the header is real, which is all the app reads: a photo that is
 * already a small JPEG is sent as it is, so it never goes near a decoder.
 * That is what lets the comment survive — the stand-in reader looks for it to
 * know which answer the test is asking for, exactly as the rate con fixtures
 * do.
 */
export function pageJpeg(
  asking?: 'unreadable' | 'unsigned' | 'wrongkind',
): { name: string; mimeType: string; buffer: Buffer } {
  const comment = asking === undefined ? '' : `TM-STANDIN:${asking}`;
  const commentBytes = Buffer.from(comment, 'latin1');

  const com =
    comment === ''
      ? []
      : [0xff, 0xfe, ((commentBytes.length + 2) >> 8) & 0xff, (commentBytes.length + 2) & 0xff, ...commentBytes];

  const width = 1200;
  const height = 900;

  const sof = [
    0xff, 0xc0,
    0x00, 0x11,
    0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    3,
    ...Array.from({ length: 9 }, () => 0x01),
  ];

  return {
    name: 'page.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from([0xff, 0xd8, ...com, ...sof, 0xff, 0xd9]),
  };
}

/** Arrive at, and leave, the stop the driver is on. */
export async function workTheStop(page: Page): Promise<void> {
  await page.getByRole('button', { name: "I've arrived" }).click();
  await expect(page.getByText('You arrived')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /leaving/ }).click();
  await expect(page.getByText(/waiting/)).toBeHidden({ timeout: 60_000 });
}
