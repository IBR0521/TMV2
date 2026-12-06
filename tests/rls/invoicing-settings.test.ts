import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { invoiceLoad } from '@/server/services/billing';
import {
  getInvoicingSettings,
  saveInvoicingSettings,
} from '@/server/services/invoicing-settings';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Settings → Invoicing, against real rows.
 *
 * Everything here changes what a carrier bills, which is why it is tested
 * through the services rather than only in the form: a wrong default term or
 * a tax applied the wrong way round is wrong on every invoice at once.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let customerId: string;
let truckId: string;

const TODAY = '2026-11-29';

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Settings');
  const person = carrier.people.owner;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: carrier.companyId,
    role: 'owner',
    driverId: null,
  };

  const { data: customer } = await admin
    .from('customers')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();
  customerId = customer!.id;

  // The carrier's own default is the one under test, so the customer must not
  // have terms of their own.
  await admin
    .from('customers')
    .update({ payment_terms_days: null })
    .eq('company_id', carrier.companyId)
    .eq('id', customerId);

  const { data: truck } = await admin
    .from('trucks')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();
  truckId = truck!.id;
}, 120_000);

async function deliveredLoad(amountCents: number): Promise<string> {
  const { data: load, error } = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: `SET-${Math.random().toString(36).slice(2, 8)}`,
      status: 'delivered',
      customer_id: customerId,
      driver_id: carrier.fleet.driverId,
      truck_id: truckId,
    })
    .select('id')
    .single();

  if (error) throw new Error(`load: ${error.message}`);

  const charge = await admin.from('load_charges').insert({
    company_id: carrier.companyId,
    load_id: load.id,
    kind: 'linehaul',
    amount_cents: amountCents,
    bill_customer: true,
  });
  if (charge.error) throw new Error(`charge: ${charge.error.message}`);

  return load.id;
}

const invoiceRow = async (invoiceId: string) => {
  const { data } = await admin
    .from('invoices')
    .select('issued_on, due_on, subtotal_cents, tax_cents, total_cents')
    .eq('company_id', carrier.companyId)
    .eq('id', invoiceId)
    .single();

  return data!;
};

describe('what a carrier starts with', () => {
  it('is thirty days, no tax, and a POD before anything goes out', async () => {
    const settings = await getInvoicingSettings(ctx);

    expect(settings.defaultTermsDays).toBe(30);
    expect(settings.tax.enabled).toBe(false);
    expect(settings.requires).toEqual(['pod']);
  }, 120_000);
});

describe('the carrier default terms', () => {
  it('set the due date for a customer with none of their own', async () => {
    const before = await getInvoicingSettings(ctx);

    await saveInvoicingSettings(ctx, {
      prefix: before.prefix,
      nextNumber: before.nextNumber,
      defaultTermsDays: 15,
      taxEnabled: false,
      taxRateBp: 0,
      taxName: 'Tax',
      taxInclusive: false,
      requires: ['pod'],
    });

    const invoiceId = await invoiceLoad(ctx, await deliveredLoad(100_000));
    const row = await invoiceRow(invoiceId);

    // Fifteen days after it was issued — read from the invoice itself rather
    // than from a date in this file, which is only true on one day.
    const due = new Date(`${row.due_on}T00:00:00Z`);
    const issued = new Date(`${row.issued_on}T00:00:00Z`);
    expect(Math.round((due.getTime() - issued.getTime()) / 86_400_000)).toBe(15);
  }, 120_000);
});

describe('tax, when a carrier charges it', () => {
  it('is added on top of the rate', async () => {
    const before = await getInvoicingSettings(ctx);

    await saveInvoicingSettings(ctx, {
      prefix: before.prefix,
      nextNumber: before.nextNumber,
      defaultTermsDays: before.defaultTermsDays,
      taxEnabled: true,
      taxRateBp: 825,
      taxName: 'GST',
      taxInclusive: false,
      requires: ['pod'],
    });

    const invoiceId = await invoiceLoad(ctx, await deliveredLoad(100_000));
    const row = await invoiceRow(invoiceId);

    expect(row.subtotal_cents).toBe(100_000);
    expect(row.tax_cents).toBe(8_250);
    expect(row.total_cents).toBe(108_250);
  }, 120_000);

  it('is backed out of a rate that already contains it', async () => {
    const before = await getInvoicingSettings(ctx);

    await saveInvoicingSettings(ctx, {
      prefix: before.prefix,
      nextNumber: before.nextNumber,
      defaultTermsDays: before.defaultTermsDays,
      taxEnabled: true,
      taxRateBp: 825,
      taxName: 'GST',
      taxInclusive: true,
      requires: ['pod'],
    });

    const invoiceId = await invoiceLoad(ctx, await deliveredLoad(108_250));
    const row = await invoiceRow(invoiceId);

    // The customer still owes what the rate said: the tax came out of it.
    expect(row.total_cents).toBe(108_250);
    expect(row.subtotal_cents).toBe(100_000);
    expect(row.tax_cents).toBe(8_250);
  }, 120_000);
});

describe('invoice numbering', () => {
  it('cannot be set back to a number already issued', async () => {
    const before = await getInvoicingSettings(ctx);

    await expect(
      saveInvoicingSettings(ctx, {
        prefix: before.prefix,
        nextNumber: before.nextNumber - 1,
        defaultTermsDays: before.defaultTermsDays,
        taxEnabled: false,
        taxRateBp: 0,
        taxName: 'Tax',
        taxInclusive: false,
        requires: ['pod'],
      }),
    ).rejects.toThrow(/only go forward/);
  }, 120_000);
});
