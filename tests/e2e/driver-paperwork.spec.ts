import { expect, test, type Browser } from '@playwright/test';
import { adminDb } from '../support/supabase';
import { signUp, uniqueAccount } from './support/accounts';
import { arrangeALoad, inviteTheDriver, pageJpeg, workTheStop } from './support/driver';

/**
 * Phase 4b: a photograph at a dock becomes the office's paperwork.
 *
 * The driver works both stops, photographs the POD, and the office ends up
 * with a document on the load and a card telling them what to do about it.
 *
 * With no API key the reader is a stand-in, which is why the load is not
 * delivered automatically here: a load delivered on an invented verdict is
 * the worst thing this phase could do, so the rule offers the card instead
 * and accepting it does the same thing the automatic move would have done.
 */
test.setTimeout(240_000);

async function aDriverOnTheRoad(browser: Browser) {
  const office = await browser.newContext();
  const officePage = await office.newPage();
  await arrangeALoad(officePage);

  const driver = uniqueAccount('driver');
  const link = await inviteTheDriver(officePage, driver.email);

  const phone = await browser.newContext();
  const phonePage = await phone.newPage();

  await signUp(phonePage, driver.email, driver.name);
  // The session cookie lands with this navigation. Opening the invitation
  // before it does shows the signed-out page, with no button to accept.
  await expect(phonePage).toHaveURL(/\/onboarding$/);

  await phonePage.goto(new URL(link).pathname);
  await phonePage.getByRole('button', { name: 'Accept invitation' }).click();
  // A driver lands on the website like everybody else; this test is the
  // phone app, which opens its own screens at /d.
  await expect(phonePage).toHaveURL(/\/today$/, { timeout: 30_000 });
  await phonePage.goto('/d');

  return { office, officePage, phone, phonePage };
}

test('a POD photographed at the dock reaches the office and finishes the load', async ({
  browser,
}) => {
  const { office, officePage, phone, phonePage } = await aDriverOnTheRoad(browser);

  // The pickup, then the delivery: the load is in transit and the truck is at
  // the last stop.
  await workTheStop(phonePage);
  await expect(phonePage.getByText('Stop 2 of 2 · Delivery')).toBeVisible({ timeout: 30_000 });
  await phonePage.getByRole('button', { name: "I've arrived" }).click();
  await expect(phonePage.getByText('You arrived')).toBeVisible({ timeout: 30_000 });

  // Two pages of a proof of delivery.
  await phonePage.getByRole('link', { name: 'Capture' }).click();
  await expect(phonePage.getByText(/Proof of delivery · Load #/)).toBeVisible();

  await phonePage.getByLabel('Photograph it').setInputFiles(pageJpeg());
  await expect(phonePage.getByText('Page 1')).toBeVisible({ timeout: 30_000 });

  await phonePage.getByLabel('Add another page').setInputFiles(pageJpeg());
  await expect(phonePage.getByText('Page 2')).toBeVisible();

  // One of them was no good; it comes off before anything is sent.
  await phonePage.getByRole('button', { name: 'Remove' }).last().click();
  await expect(phonePage.getByText('Page 2')).toBeHidden();

  await phonePage.getByRole('button', { name: 'Send it' }).click();
  // The pages going is what says the photograph has actually left. The
  // "waiting" badge drops the moment the request is handed to the network,
  // which is too early to navigate away from: under `next start` the first
  // goto below then aborts an upload still in flight, and the office never
  // gets the document at all. It cost an afternoon.
  await expect(phonePage.getByText('Page 1')).toBeHidden({ timeout: 60_000 });
  await expect(phonePage.getByText(/waiting/)).toBeHidden({ timeout: 60_000 });

  // The office has the document on the load, and a card about it. Today
  // carries new cards over Realtime — today-live.spec.ts is what proves that
  // — but this test is about the paperwork, so it asks again rather than
  // depending on a socket that has been idle through six screens of setup.
  await expect(async () => {
    await officePage.goto('/today');
    await expect(officePage.getByText(/has a signed POD on its last stop/)).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000 });

  await expect(officePage.getByText(/document reading is not switched on/)).toBeVisible();

  // Accepting it runs the same service the automatic move would have run.
  await officePage.getByRole('button', { name: 'Mark delivered' }).first().click();
  // Wait for the card to clear before leaving: going straight to another page
  // can cut the request off on its way out.
  await expect(officePage.getByText(/has a signed POD on its last stop/)).toBeHidden({ timeout: 30_000 });

  // Reloaded until it shows: the worker moves the load a moment after the
  // phone's taps arrive, and a page opened in between keeps what it was
  // given. Waiting on one page load made this pass or fail by timing.
  await expect(async () => {
    await officePage.goto('/loads');
    await expect(officePage.getByText('Delivered').first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });

  // Phase 5a: a delivered load drafts its own invoice from the charges that
  // came off the rate con, and one click sends it. The whole chain, from a
  // photograph at a dock to a bill, with nobody typing a figure.
  await expect(async () => {
    await officePage.goto('/billing?view=draft');
    await expect(officePage.getByRole('region', { name: 'Invoices' })).toContainText('$2,712.00', {
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000 });

  await officePage.getByRole('link', { name: /^INV-\d+$/ }).first().click();
  await expect(officePage.getByText('Linehaul', { exact: true })).toBeVisible();
  await expect(officePage.getByText('Fuel surcharge', { exact: true })).toBeVisible();

  const invoiceUrl = officePage.url();

  // Phase 5b: the broker came off a rate con, which never carries an accounts
  // payable address, so there is nowhere to send this yet. Somebody in the
  // office puts it in once, on the customer, and every invoice after it goes
  // there.
  await officePage.goto('/customers');
  await officePage.getByRole('link', { name: 'Northline Logistics' }).click();
  await officePage.getByLabel('Billing email').fill('ap@northline-logistics.test');
  await officePage.getByRole('button', { name: 'Save' }).click();

  // The list is where it shows, which is also how this waits for the save.
  await expect(async () => {
    await officePage.goto('/customers');
    await expect(officePage.getByRole('region', { name: 'Customers' })).toContainText(
      'ap@northline-logistics.test',
      { timeout: 5_000 },
    );
  }).toPass({ timeout: 30_000 });

  await officePage.goto(invoiceUrl);
  await officePage.getByRole('button', { name: 'Send it' }).click();
  await expect(officePage.getByText('Sent').first()).toBeVisible({ timeout: 30_000 });

  // Phase 5b: what went out is a packet, not a bare invoice. The broker's
  // billing department wants the invoice page and the paper behind it in one
  // PDF, which is why the POD the driver photographed four screens ago is
  // listed here as part of it.
  const packet = officePage.getByRole('region', { name: 'Packet' });
  await expect(packet).toContainText('Invoice');
  await expect(packet).toContainText('Rate con');
  await expect(packet).toContainText('POD');
  await expect(officePage.getByRole('button', { name: 'Open the packet' })).toBeVisible();

  // It was addressed to the broker's accounts payable, and with no Resend key
  // the sender is a stand-in — which the screen says in words, rather than
  // letting a carrier believe a bill went out that did not.
  await expect(officePage.getByText('Emailed to ap@northline-logistics.test.')).toBeVisible();
  await expect(officePage.getByText(/no email account is set up yet/)).toBeVisible();

  await office.close();
  await phone.close();
});

test('a photograph nobody can read is sent back to the driver', async ({ browser }) => {
  const { office, officePage, phone, phonePage } = await aDriverOnTheRoad(browser);

  await workTheStop(phonePage);

  await phonePage.getByRole('link', { name: 'Capture' }).click();
  await phonePage.getByLabel('Photograph it').setInputFiles(pageJpeg('unreadable'));
  await expect(phonePage.getByText('Page 1')).toBeVisible({ timeout: 30_000 });
  await phonePage.getByRole('button', { name: 'Send it' }).click();
  // The pages going is what says the photograph has actually left. The
  // "waiting" badge drops the moment the request is handed to the network,
  // which is too early to navigate away from: under `next start` the first
  // goto below then aborts an upload still in flight, and the office never
  // gets the document at all. It cost an afternoon.
  await expect(phonePage.getByText('Page 1')).toBeHidden({ timeout: 60_000 });
  await expect(phonePage.getByText(/waiting/)).toBeHidden({ timeout: 60_000 });

  // The driver is told, on the screen they are already looking at, because
  // they are the only person who can fix it and only while they are here.
  //
  // On a real phone a notification brings this over in seconds (phase 4c).
  // A Chromium context in a test has no push service, so opening the app
  // again stands in for being told — which is also what a driver with alerts
  // switched off would do.
  await expect(async () => {
    await phonePage.goto('/d');
    await expect(phonePage.getByText(/too blurred/)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await expect(phonePage.getByText('Take it again', { exact: true })).toBeVisible();

  // And the office, who cannot see any of that, is told a load is waiting.
  await expect(async () => {
    await officePage.goto('/today');
    await expect(officePage.getByText(/photograph .* paperwork again/)).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000 });

  await office.close();
  await phone.close();
});

/**
 * Found by the owner on the live site, 22 December 2026: once the load was
 * delivered the phone said "Nothing assigned to you", and the POD and BOL had
 * nowhere to go. A delivered load now stays on the phone while its POD is
 * missing, with a way to send it.
 */
test('a delivered load stays on the phone until its paperwork is sent', async ({ browser }) => {
  const { office, officePage, phone, phonePage } = await aDriverOnTheRoad(browser);

  // Both stops worked, nothing photographed.
  await workTheStop(phonePage);
  await expect(phonePage.getByText('Stop 2 of 2 · Delivery')).toBeVisible({ timeout: 30_000 });
  await workTheStop(phonePage);

  // The office marks it delivered, as it would from the load page. Written
  // straight to the load so this test is about the phone, not that button.
  const admin = adminDb();
  const { data: driverRow } = await admin.from('drivers').select('id').eq('name', 'Dee Baker').order('created_at', { ascending: false }).limit(1).single();
  const { data: load } = await admin.from('loads').select('id, load_number').eq('driver_id', driverRow!.id).single();
  await admin.from('loads').update({ status: 'delivered', delivered_at: new Date().toISOString() }).eq('id', load!.id);

  // The phone still shows it, says what is missing, and offers the way.
  await expect(async () => {
    await phonePage.goto('/d');
    await expect(phonePage.getByText(`Load #${load!.load_number} is delivered`)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect(phonePage.getByText('Nothing assigned to you')).toHaveCount(0);
  await expect(phonePage.getByText(/Send the signed POD and the BOL/)).toBeVisible();

  await phonePage.getByRole('link', { name: 'Send paperwork' }).click();
  await expect(phonePage.getByText(`Proof of delivery · Load #${load!.load_number}`)).toBeVisible();

  await phonePage.getByLabel('Photograph it').setInputFiles(pageJpeg());
  await expect(phonePage.getByText('Page 1')).toBeVisible({ timeout: 30_000 });
  await phonePage.getByRole('button', { name: 'Send it' }).click();
  await expect(phonePage.getByText('Page 1')).toBeHidden({ timeout: 60_000 });
  await expect(phonePage.getByText(/waiting/)).toBeHidden({ timeout: 60_000 });

  // It reached the office, on that load.
  await expect(async () => {
    const { count } = await admin
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('load_id', load!.id)
      .eq('kind', 'pod');
    expect(count).toBe(1);
  }).toPass({ timeout: 90_000 });

  // And the phone now says the POD is in.
  await expect(async () => {
    await phonePage.goto('/d');
    await expect(phonePage.getByText('The POD is in.', { exact: false })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  await office.close();
  await phone.close();
});
