import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { books, exportBooks } from '@/server/services/exports';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The QuickBooks export against real rows.
 *
 * docs/build-plan.md, phase 8 item 9. The shapes are checked in
 * tests/domain/quickbooks.test.ts; this checks the one thing only the
 * database can get wrong — what goes in the file and what stays out. A
 * voided invoice in somebody's ledger has to be reversed by hand.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;

const FROM = '2026-11-01';
const TO = '2026-11-30';

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Ledger');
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

  // The fixture carrier comes with an invoice, a payment and a cost of its
  // own; this test writes its own and counts only those.
  await admin.from('payment_allocations').delete().eq('company_id', carrier.companyId);
  await admin.from('factoring_submissions').delete().eq('company_id', carrier.companyId);
  await admin.from('payments').delete().eq('company_id', carrier.companyId);
  await admin.from('invoice_lines').delete().eq('company_id', carrier.companyId);
  await admin.from('invoices').delete().eq('company_id', carrier.companyId);
  await admin.from('expenses').delete().eq('company_id', carrier.companyId);

  const { data: customer } = await admin
    .from('customers')
    .insert({ company_id: carrier.companyId, name: 'Smith, Jones and Co', payment_terms_days: 45 })
    .select('id')
    .single();

  // One sent, one still a draft, one voided: only the first belongs in a
  // ledger.
  const { data: made } = await admin
    .from('invoices')
    .insert([
      {
        company_id: carrier.companyId,
        invoice_number: 'E-1',
        customer_id: customer!.id,
        status: 'sent',
        issued_on: '2026-11-10',
        due_on: '2026-12-25',
        subtotal_cents: 288_000,
        total_cents: 288_000,
      },
      {
        company_id: carrier.companyId,
        invoice_number: 'E-2',
        customer_id: customer!.id,
        status: 'draft',
        issued_on: '2026-11-11',
        due_on: '2026-12-26',
        subtotal_cents: 100_000,
        total_cents: 100_000,
      },
      {
        company_id: carrier.companyId,
        invoice_number: 'E-3',
        customer_id: customer!.id,
        status: 'void',
        issued_on: '2026-11-12',
        due_on: '2026-12-27',
        subtotal_cents: 50_000,
        total_cents: 50_000,
        voided_at: new Date().toISOString(),
        void_reason: 'Billed twice',
      },
      {
        company_id: carrier.companyId,
        invoice_number: 'E-4',
        customer_id: customer!.id,
        status: 'sent',
        issued_on: '2026-10-03',
        due_on: '2026-11-17',
        subtotal_cents: 70_000,
        total_cents: 70_000,
      },
    ])
    .select('id, invoice_number');

  const sent = made!.find((invoice) => invoice.invoice_number === 'E-1')!.id;

  await admin.from('invoice_lines').insert([
    {
      company_id: carrier.companyId,
      invoice_id: sent,
      kind: 'linehaul',
      description: 'Memphis, TN to Dallas, TX',
      amount_cents: 250_000,
      seq: 1,
    },
    {
      company_id: carrier.companyId,
      invoice_id: sent,
      kind: 'fuel_surcharge',
      description: 'Fuel surcharge',
      amount_cents: 38_000,
      seq: 2,
    },
  ]);

  await admin.from('payments').insert([
    {
      company_id: carrier.companyId,
      customer_id: customer!.id,
      amount_cents: 288_000,
      received_on: '2026-11-28',
      method: 'check',
      reference: 'CHK-88214',
    },
    {
      company_id: carrier.companyId,
      customer_id: customer!.id,
      amount_cents: 10_000,
      received_on: '2026-11-29',
      method: 'ach',
      reference: 'GONE',
      voided_at: new Date().toISOString(),
      void_reason: 'Returned',
    },
  ]);

  await admin.from('expenses').insert({
    company_id: carrier.companyId,
    category: 'tolls',
    spent_on: '2026-11-20',
    amount_cents: 4_280,
    vendor: 'Oklahoma Turnpike',
  });
});

describe('what goes in the file', () => {
  it('takes what was sent, received and paid, and leaves drafts and voids out', async () => {
    const all = await books(ctx, FROM, TO);

    expect(all.invoices.map((invoice) => invoice.number)).toEqual(['E-1']);
    expect(all.payments.map((payment) => payment.reference)).toEqual(['CHK-88214']);
    expect(all.expenses).toHaveLength(1);
  });

  it('carries the customer, its terms and the lines in order', async () => {
    const [invoice] = (await books(ctx, FROM, TO)).invoices;

    expect(invoice!.customer).toBe('Smith, Jones and Co');
    expect(invoice!.terms).toBe('Net 45');
    expect(invoice!.lines.map((line) => line.kind)).toEqual(['linehaul', 'fuel_surcharge']);
  });
});

describe('the files themselves', () => {
  it('builds an IIF that balances, with a name for the browser to save', async () => {
    const file = await exportBooks(ctx, 'iif', FROM, TO);

    expect(file.filename).toBe('truckmates-quickbooks-2026-11-01-to-2026-11-30.iif');
    expect(file.count).toBe(3);

    const splits = file.body
      .split('\r\n')
      .filter((line) => line.startsWith('TRNS\t') || line.startsWith('SPL\t'))
      .map((line) => Number(line.split('\t')[6]));

    // Every penny in the file cancels out, which is what QuickBooks checks.
    expect(splits.reduce((total, amount) => total + amount, 0)).toBeCloseTo(0, 2);
  });

  it('builds the three spreadsheets', async () => {
    const invoices = await exportBooks(ctx, 'invoices', FROM, TO);
    const payments = await exportBooks(ctx, 'payments', FROM, TO);
    const expenses = await exportBooks(ctx, 'expenses', FROM, TO);

    // One row per line on the one invoice, plus the header.
    expect(invoices.body.trim().split('\n')).toHaveLength(3);
    expect(payments.body).toContain('"CHK-88214"');
    expect(expenses.body).toContain('"Tolls"');
    expect(expenses.filename.endsWith('.csv')).toBe(true);
  });

  it('gives an empty window an empty file rather than an error', async () => {
    const file = await exportBooks(ctx, 'iif', '2020-01-01', '2020-01-31');

    expect(file.count).toBe(0);
    expect(file.body.split('\r\n').filter((line) => line === 'ENDTRNS')).toHaveLength(0);
  });
});

describe('another carrier', () => {
  it('exports nothing of this one', async () => {
    const other = await createCarrier(admin, 'Rivalledger');
    const theirs = other.people.owner;

    const all = await books(
      {
        userId: theirs.userId,
        authId: '',
        email: theirs.email,
        name: 'owner',
        db: theirs.db,
        companyId: other.companyId,
        role: 'owner',
        driverId: null,
      },
      FROM,
      TO,
    );

    expect(all.invoices.map((invoice) => invoice.number)).not.toContain('E-1');
    expect(all.payments.map((payment) => payment.reference)).not.toContain('CHK-88214');
  });
});
