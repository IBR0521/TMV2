import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import {
  aging,
  getInvoice,
  invoiceLoad,
  listInvoices,
  payRecordFor,
  sendInvoice,
  recordPayment,
  voidPayment,
} from '@/server/services/billing';
import { removeCharge, saveCharge } from '@/server/services/loads';
import { listFactors, saveFactor, submitToFactor } from '@/server/services/factoring';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The money, from the service down to the database.
 *
 * docs/build-plan.md, phase 5 "done when": one $8,400 payment split across
 * four invoices with the right balance on each, and AR aging totals that
 * match a fixture. Both are here, against real rows — the arithmetic has its
 * own tests in tests/domain/invoice.test.ts, and this is about what the
 * tables and the services do with it.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let customerId: string;
let truckId: string;

const TODAY = '2026-11-29';

function ctxFor(held: Carrier): Ctx {
  const person = held.people.owner;
  return {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: held.companyId,
    role: 'owner',
    driverId: null,
  };
}

/**
 * A delivered load with one billable charge, ready to invoice. It carries a
 * driver and a truck because phase 3a's check constraint insists a load that
 * has been delivered was driven by somebody.
 */
async function deliveredLoad(amountCents: number, dueOn: string): Promise<string> {
  const { data: load, error } = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: `BILL-${Math.random().toString(36).slice(2, 8)}`,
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

  const invoiceId = await invoiceLoad(ctx, load.id);

  // The due date comes from the customer's terms; these tests want known
  // ages, so they are set here rather than waiting thirty days.
  const due = await admin
    .from('invoices')
    .update({ due_on: dueOn })
    .eq('id', invoiceId)
    .eq('company_id', carrier.companyId);
  if (due.error) throw new Error(`due: ${due.error.message}`);

  await sendInvoice(ctx, invoiceId, TODAY);
  return invoiceId;
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Books');
  ctx = ctxFor(carrier);

  const { data } = await admin
    .from('customers')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();

  customerId = data!.id;

  const { data: truck } = await admin
    .from('trucks')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();

  truckId = truck!.id;

  // The fixture carrier comes with one invoice of its own; these tests count
  // their own rows, so it goes.
  await admin.from('invoices').delete().eq('company_id', carrier.companyId);

  // These tests are about the money. Paperwork is its own describe at the
  // bottom, which asks for a POD again while it runs.
  await requirePaper([]);
}, 120_000);

async function requirePaper(kinds: string[]): Promise<void> {
  const { error } = await admin
    .from('companies')
    .update({ invoice_requires: kinds })
    .eq('id', carrier.companyId);
  if (error) throw new Error(`invoice_requires: ${error.message}`);
}

describe('drafting an invoice from a load', () => {
  it('takes its lines from the billable charges, and a number of its own', async () => {
    const invoiceId = await deliveredLoad(252_000, '2026-12-31');
    const invoices = await listInvoices(ctx, TODAY);
    const invoice = invoices.find((row) => row.id === invoiceId);

    expect(invoice?.totalCents).toBe(252_000);
    expect(invoice?.balanceCents).toBe(252_000);
    expect(invoice?.invoiceNumber).toMatch(/^INV-\d+$/);
    expect(invoice?.status).toBe('sent');
  });

  // The rule can fire twice, and an office can click twice.
  it('refuses to invoice the same load again', async () => {
    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `TWICE-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        customer_id: customerId,
        driver_id: carrier.fleet.driverId,
        truck_id: truckId,
      })
      .select('id')
      .single();

    await admin.from('load_charges').insert({
      company_id: carrier.companyId,
      load_id: load!.id,
      kind: 'linehaul',
      amount_cents: 100_000,
      bill_customer: true,
    });

    await invoiceLoad(ctx, load!.id);
    await expect(invoiceLoad(ctx, load!.id)).rejects.toThrow(/already on an invoice/);
  });

  /**
   * The same two clicks, arriving together.
   *
   * Found while reviewing every SECURITY INVOKER function for phase 8 item
   * 11. The sequential case above has always been covered; this one was not,
   * and it is the one that actually happens — a double-click sends two server
   * actions, and "is this load already invoiced?" is answered by each of them
   * from a snapshot taken before the other had committed. The guard reads as
   * though it settles the question, and on its own it does not.
   */
  it('refuses the second of two clicks that arrive together', async () => {
    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `RACE-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        customer_id: customerId,
        driver_id: carrier.fleet.driverId,
        truck_id: truckId,
      })
      .select('id')
      .single();

    await admin.from('load_charges').insert({
      company_id: carrier.companyId,
      load_id: load!.id,
      kind: 'linehaul',
      amount_cents: 140_000,
      bill_customer: true,
    });

    const both = await Promise.allSettled([
      invoiceLoad(ctx, load!.id),
      invoiceLoad(ctx, load!.id),
    ]);

    const made = both.filter((outcome) => outcome.status === 'fulfilled');
    const refused = both.filter((outcome) => outcome.status === 'rejected');

    expect(made).toHaveLength(1);
    expect(refused).toHaveLength(1);

    // And what matters more than which call won: one invoice, not two. A
    // carrier who sends both has billed a broker twice for one load.
    const { data: lines } = await admin
      .from('invoice_lines')
      .select('invoice_id, invoices!inner(status)')
      .eq('load_id', load!.id);

    const live = (lines ?? []).filter(
      (line) => (line.invoices as unknown as { status: string }).status !== 'void',
    );
    expect(new Set(live.map((line) => line.invoice_id)).size).toBe(1);
  });

  it('refuses a load that has not been delivered', async () => {
    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `EARLY-${Math.random().toString(36).slice(2, 8)}`,
        status: 'booked',
        customer_id: customerId,
      })
      .select('id')
      .single();

    await expect(invoiceLoad(ctx, load!.id)).rejects.toThrow(/delivered/);
  });
});

/**
 * The one from the build plan: a broker pays $8,400 for four loads with one
 * cheque, and every invoice has to end up showing the right balance.
 */
describe('one cheque across four invoices', () => {
  it('splits, and each invoice knows what is left', async () => {
    const amounts = [250_000, 180_000, 310_000, 100_000];
    const ids: string[] = [];

    for (const amount of amounts) {
      ids.push(await deliveredLoad(amount, '2026-12-31'));
    }

    // $8,400 against $8,400 of invoices: three paid in full, the fourth
    // short by $100 because that is what the broker sent.
    const paymentId = await recordPayment(
      ctx,
      {
        customerId,
        amountCents: 840_000,
        receivedOn: TODAY,
        method: 'check',
        reference: '104872',
        notes: null,
        allocations: [
          { invoiceId: ids[0]!, amountCents: 250_000 },
          { invoiceId: ids[1]!, amountCents: 180_000 },
          { invoiceId: ids[2]!, amountCents: 310_000 },
          { invoiceId: ids[3]!, amountCents: 100_000 },
        ],
      },
      TODAY,
    );

    expect(paymentId).toBeTruthy();

    const invoices = await listInvoices(ctx, TODAY);
    const byId = new Map(invoices.map((row) => [row.id, row] as const));

    for (const [index, id] of ids.entries()) {
      const invoice = byId.get(id);
      expect(invoice?.paidCents).toBe(amounts[index]);
      expect(invoice?.balanceCents).toBe(0);
      expect(invoice?.status).toBe('paid');
    }
  });

  it('leaves an invoice part paid when the cheque is short', async () => {
    const invoiceId = await deliveredLoad(200_000, '2026-12-31');

    await recordPayment(
      ctx,
      {
        customerId,
        amountCents: 120_000,
        receivedOn: TODAY,
        method: 'ach',
        reference: null,
        notes: null,
        allocations: [{ invoiceId, amountCents: 120_000 }],
      },
      TODAY,
    );

    const invoice = (await listInvoices(ctx, TODAY)).find((row) => row.id === invoiceId);

    expect(invoice?.paidCents).toBe(120_000);
    expect(invoice?.balanceCents).toBe(80_000);
    expect(invoice?.status).toBe('partly_paid');
  });

  it('refuses a split that is more than the cheque', async () => {
    const invoiceId = await deliveredLoad(500_000, '2026-12-31');

    await expect(
      recordPayment(
        ctx,
        {
          customerId,
          amountCents: 100_000,
          receivedOn: TODAY,
          method: 'check',
          reference: null,
          notes: null,
          allocations: [{ invoiceId, amountCents: 400_000 }],
        },
        TODAY,
      ),
    ).rejects.toThrow(/more than the payment/);
  });

  it('refuses to put more on an invoice than it is owed', async () => {
    const invoiceId = await deliveredLoad(50_000, '2026-12-31');

    await expect(
      recordPayment(
        ctx,
        {
          customerId,
          amountCents: 100_000,
          receivedOn: TODAY,
          method: 'check',
          reference: null,
          notes: null,
          allocations: [{ invoiceId, amountCents: 90_000 }],
        },
        TODAY,
      ),
    ).rejects.toThrow(/left on it/);
  });

  // Money that was never there should not keep an invoice looking paid.
  it('puts an invoice back when the payment is voided', async () => {
    const invoiceId = await deliveredLoad(70_000, '2026-12-31');

    const paymentId = await recordPayment(
      ctx,
      {
        customerId,
        amountCents: 70_000,
        receivedOn: TODAY,
        method: 'check',
        reference: 'BOUNCED',
        notes: null,
        allocations: [{ invoiceId, amountCents: 70_000 }],
      },
      TODAY,
    );

    expect((await listInvoices(ctx, TODAY)).find((row) => row.id === invoiceId)?.status).toBe('paid');

    await voidPayment(ctx, paymentId, 'The cheque bounced', TODAY);

    const after = (await listInvoices(ctx, TODAY)).find((row) => row.id === invoiceId);
    expect(after?.paidCents).toBe(0);
    expect(after?.balanceCents).toBe(70_000);
    expect(after?.status).toBe('sent');
  });
});

describe('AR aging', () => {
  it('adds up to the fixture, by how late each invoice is', async () => {
    const fresh = await createCarrier(admin, 'Aging');
    const theirCtx = ctxFor(fresh);

    await admin.from('invoices').delete().eq('company_id', fresh.companyId);

    const { data: customer } = await admin
      .from('customers')
      .select('id')
      .eq('company_id', fresh.companyId)
      .limit(1)
      .single();

    // Four invoices, one in each column, plus one not due yet.
    const fixture = [
      { dueOn: '2026-12-15', amountCents: 100_000, bucket: 'current' },
      { dueOn: '2026-11-20', amountCents: 200_000, bucket: '1-30' },
      { dueOn: '2026-10-10', amountCents: 300_000, bucket: '31-60' },
      { dueOn: '2026-09-05', amountCents: 400_000, bucket: '61-90' },
      { dueOn: '2026-06-01', amountCents: 500_000, bucket: '90+' },
    ] as const;

    for (const [index, entry] of fixture.entries()) {
      const { data: invoice } = await admin
        .from('invoices')
        .insert({
          company_id: fresh.companyId,
          invoice_number: `AGE-${index}`,
          customer_id: customer!.id,
          status: 'sent',
          issued_on: '2026-06-01',
          due_on: entry.dueOn,
          subtotal_cents: entry.amountCents,
          tax_cents: 0,
          total_cents: entry.amountCents,
        })
        .select('id')
        .single();

      await admin.from('invoice_lines').insert({
        company_id: fresh.companyId,
        invoice_id: invoice!.id,
        kind: 'linehaul',
        description: 'Linehaul',
        amount_cents: entry.amountCents,
      });
    }

    expect(await aging(theirCtx, TODAY)).toEqual({
      current: 100_000,
      '1-30': 200_000,
      '31-60': 300_000,
      '61-90': 400_000,
      '90+': 500_000,
    });
  }, 120_000);

  it('counts what is left, not what was billed', async () => {
    const fresh = await createCarrier(admin, 'Partly');
    const theirCtx = ctxFor(fresh);
    await admin.from('invoices').delete().eq('company_id', fresh.companyId);

    const { data: customer } = await admin
      .from('customers')
      .select('id')
      .eq('company_id', fresh.companyId)
      .limit(1)
      .single();

    const { data: invoice } = await admin
      .from('invoices')
      .insert({
        company_id: fresh.companyId,
        invoice_number: 'PART-1',
        customer_id: customer!.id,
        status: 'sent',
        issued_on: '2026-10-01',
        due_on: '2026-11-01',
        subtotal_cents: 300_000,
        tax_cents: 0,
        total_cents: 300_000,
      })
      .select('id')
      .single();

    await recordPayment(
      theirCtx,
      {
        customerId: customer!.id,
        amountCents: 100_000,
        receivedOn: TODAY,
        method: 'check',
        reference: null,
        notes: null,
        allocations: [{ invoiceId: invoice!.id, amountCents: 100_000 }],
      },
      TODAY,
    );

    const totals = await aging(theirCtx, TODAY);
    expect(totals['1-30']).toBe(200_000);
  }, 120_000);
});

/**
 * Phase 5b, build-plan step 8: a lumper the driver paid becomes a billable
 * line. The card puts the charge on the load with no figure on it and the
 * office types what the receipt says — which means the invoice has to follow
 * a charge that changes after it was drafted.
 */
describe('a charge that lands after the invoice was drafted', () => {
  async function deliveredDraft(amountCents: number): Promise<{ loadId: string; invoiceId: string }> {
    const { data: load, error } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `LUMP-${Math.random().toString(36).slice(2, 8)}`,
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

    return { loadId: load.id, invoiceId: await invoiceLoad(ctx, load.id) };
  }

  const totalOf = async (invoiceId: string): Promise<number> => {
    const { data } = await admin
      .from('invoices')
      .select('total_cents')
      .eq('company_id', carrier.companyId)
      .eq('id', invoiceId)
      .single();

    return data!.total_cents;
  };

  it('puts the lumper on the draft invoice, and follows the figure the office types', async () => {
    const { loadId, invoiceId } = await deliveredDraft(180_000);

    // What accepting the card does: the charge, with nothing on it yet.
    const chargeId = await saveCharge(ctx, {
      loadId,
      kind: 'lumper',
      description: 'Lumper at Kroger DC 42 paid by Dee Baker',
      amountCents: 0,
      billCustomer: true,
      payDriver: true,
    });

    expect(await totalOf(invoiceId)).toBe(180_000);

    // Then the office reads the receipt: $125.
    await saveCharge(ctx, {
      id: chargeId,
      loadId,
      kind: 'lumper',
      description: 'Lumper at Kroger DC 42 paid by Dee Baker',
      amountCents: 12_500,
      billCustomer: true,
      payDriver: true,
    });

    expect(await totalOf(invoiceId)).toBe(192_500);

    const detail = await getInvoice(ctx, invoiceId, TODAY);
    if (detail === null) throw new Error('the invoice went missing');

    const lumper = detail.lines.find((line) => line.kind === 'lumper');
    expect(lumper?.amountCents).toBe(12_500);
    expect(lumper?.description).toContain('Kroger DC 42');
    // Still one linehaul line: the lines are rebuilt, not doubled.
    expect(detail.lines.filter((line) => line.kind === 'linehaul')).toHaveLength(1);
  }, 120_000);

  it('takes a removed charge back off the draft', async () => {
    const { loadId, invoiceId } = await deliveredDraft(200_000);

    const chargeId = await saveCharge(ctx, {
      loadId,
      kind: 'lumper',
      description: 'Lumper',
      amountCents: 9_000,
      billCustomer: true,
      payDriver: true,
    });

    expect(await totalOf(invoiceId)).toBe(209_000);

    await removeCharge(ctx, chargeId);
    expect(await totalOf(invoiceId)).toBe(200_000);
  }, 120_000);

  it('leaves a sent invoice exactly as the customer has it', async () => {
    const { loadId, invoiceId } = await deliveredDraft(150_000);
    await sendInvoice(ctx, invoiceId, TODAY);

    await saveCharge(ctx, {
      loadId,
      kind: 'lumper',
      description: 'Lumper nobody mentioned until now',
      amountCents: 7_500,
      billCustomer: true,
      payDriver: true,
    });

    expect(await totalOf(invoiceId)).toBe(150_000);
  }, 120_000);
});

/**
 * Factoring, against real rows (docs/build-plan.md, phase 5 step 1).
 *
 * The packet goes to the factor instead of the broker and the invoice is
 * marked sent, because from the carrier's side it has been: the money is
 * coming from the factor now. The three figures are worked out once, when it
 * is submitted, and then stored — a rate that changes next year must not
 * quietly rewrite what a carrier was paid last year.
 */
describe('sending an invoice to a factor', () => {
  it('splits it, addresses it to them, and refuses to do it twice', async () => {
    const factorId = await saveFactor(ctx, {
      name: 'Gulf Coast Funding',
      submissionEmail: 'docs@gulfcoast.test',
      advanceRateBp: 9_000,
      feeRateBp: 300,
      notes: null,
    });

    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `FACT-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        customer_id: customerId,
        driver_id: carrier.fleet.driverId,
        truck_id: truckId,
      })
      .select('id')
      .single();

    await admin.from('load_charges').insert({
      company_id: carrier.companyId,
      load_id: load!.id,
      kind: 'linehaul',
      amount_cents: 300_000,
      bill_customer: true,
    });

    const invoiceId = await invoiceLoad(ctx, load!.id);
    const submission = await submitToFactor(ctx, invoiceId, factorId, TODAY);

    // 90% advance on $3,000, a 3% fee, and the reserve is the remainder —
    // never a second percentage, or the books never match the statement.
    expect(submission.advanceCents).toBe(270_000);
    expect(submission.reserveCents).toBe(30_000);
    expect(submission.feeCents).toBe(9_000);
    expect(submission.advanceCents + submission.reserveCents).toBe(300_000);

    const { data: invoice } = await admin
      .from('invoices')
      .select('status, sent_to, factoring_company_id')
      .eq('company_id', carrier.companyId)
      .eq('id', invoiceId)
      .single();

    expect(invoice!.status).toBe('sent');
    expect(invoice!.sent_to).toBe('docs@gulfcoast.test');
    expect(invoice!.factoring_company_id).toBe(factorId);

    // Factored twice is a carrier paid twice for one load.
    await expect(submitToFactor(ctx, invoiceId, factorId, TODAY)).rejects.toThrow(
      /already gone to a factor/,
    );
  }, 120_000);

  it('will not send one on rates that leave the carrier owing money back', async () => {
    // Typed as the carrier read them off a contract, and saved: it is their
    // record, not ours to refuse. A 5% fee out of a 2% hold-back means the
    // carrier pays to be paid, which is a deal nobody signs on purpose — so
    // the screen says so, and nothing goes out until somebody looks again.
    const factorId = await saveFactor(ctx, {
      name: 'Bad Deal Capital',
      submissionEmail: null,
      advanceRateBp: 9_800,
      feeRateBp: 500,
      notes: null,
    });

    const factors = await listFactors(ctx);
    expect(factors.find((row) => row.id === factorId)?.problem).not.toBeNull();

    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `BAD-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        customer_id: customerId,
        driver_id: carrier.fleet.driverId,
        truck_id: truckId,
      })
      .select('id')
      .single();

    await admin.from('load_charges').insert({
      company_id: carrier.companyId,
      load_id: load!.id,
      kind: 'linehaul',
      amount_cents: 120_000,
      bill_customer: true,
    });

    const invoiceId = await invoiceLoad(ctx, load!.id);

    await expect(submitToFactor(ctx, invoiceId, factorId, TODAY)).rejects.toThrow();
  }, 120_000);
});

/**
 * The broker scorecard (docs/build-plan.md, phase 5 step 7). The arithmetic
 * has its own tests in tests/domain/pay-speed.test.ts; this is about the
 * plumbing — that the day the money arrived is read off the payment that
 * cleared the invoice, and that a voided cheque does not count as paying.
 */
describe('how fast a broker actually pays', () => {
  it('reads it off the invoices, and flags one who sits on it', async () => {
    const { data: slowBroker } = await admin
      .from('customers')
      .insert({
        company_id: carrier.companyId,
        name: 'Slow Pay Logistics',
        type: 'broker',
        payment_terms_days: 30,
      })
      .select('id')
      .single();

    // Three invoices issued in August, each paid about fifty days later.
    const issued = ['2026-08-01', '2026-08-05', '2026-08-10'];
    const received = ['2026-09-20', '2026-09-28', '2026-09-25'];

    for (let index = 0; index < issued.length; index += 1) {
      const { data: load } = await admin
        .from('loads')
        .insert({
          company_id: carrier.companyId,
          load_number: `SLOW-${Math.random().toString(36).slice(2, 8)}`,
          status: 'delivered',
          customer_id: slowBroker!.id,
          driver_id: carrier.fleet.driverId,
          truck_id: truckId,
        })
        .select('id')
        .single();

      await admin.from('load_charges').insert({
        company_id: carrier.companyId,
        load_id: load!.id,
        kind: 'linehaul',
        amount_cents: 100_000,
        bill_customer: true,
      });

      const invoiceId = await invoiceLoad(ctx, load!.id);
      await admin
        .from('invoices')
        .update({ issued_on: issued[index], due_on: '2026-08-31' })
        .eq('company_id', carrier.companyId)
        .eq('id', invoiceId);

      await sendInvoice(ctx, invoiceId, issued[index]!);

      await recordPayment(
        ctx,
        {
          customerId: slowBroker!.id,
          amountCents: 100_000,
          receivedOn: received[index]!,
          method: 'check',
          reference: null,
          notes: null,
          allocations: [{ invoiceId, amountCents: 100_000 }],
        },
        received[index]!,
      );
    }

    const record = await payRecordFor(ctx, slowBroker!.id, TODAY, 30);

    expect(record.paidCount).toBe(3);
    expect(record.averageDays).toBe(50);
    expect(record.verdict).toBe('slow');
    expect(record.words).toContain('20 over');
  }, 120_000);

  it('says nothing about a customer with no invoices', async () => {
    const { data: newBroker } = await admin
      .from('customers')
      .insert({
        company_id: carrier.companyId,
        name: 'Brand New Brokers',
        type: 'broker',
        payment_terms_days: null,
      })
      .select('id')
      .single();

    const record = await payRecordFor(ctx, newBroker!.id, TODAY, 30);

    expect(record.verdict).toBe('no history');
    expect(record.averageDays).toBeNull();
    expect(record.words).toBe('They have not paid an invoice yet.');
  }, 120_000);
});

describe('the paperwork an invoice waits on', () => {
  // The block used to be written once, when the worker drafted the invoice.
  // A POD that came in the next morning changed nothing, and the invoice said
  // "Missing POD" for good with the POD sitting on the load.
  it('blocks a draft with no POD, and lets it go once the POD is on the load', async () => {
    await requirePaper(['pod']);
    try {
      const { data: load, error } = await admin
        .from('loads')
        .insert({
          company_id: carrier.companyId,
          load_number: `PAPER-${Math.random().toString(36).slice(2, 8)}`,
          status: 'delivered',
          customer_id: customerId,
          driver_id: carrier.fleet.driverId,
          truck_id: truckId,
        })
        .select('id')
        .single();
      if (error) throw new Error(`load: ${error.message}`);

      await admin.from('load_charges').insert({
        company_id: carrier.companyId,
        load_id: load.id,
        kind: 'linehaul',
        amount_cents: 180_000,
        bill_customer: true,
      });

      const invoiceId = await invoiceLoad(ctx, load.id);

      const before = await getInvoice(ctx, invoiceId, TODAY);
      expect(before?.invoice.blockedReason).toBe('Missing POD');
      await expect(sendInvoice(ctx, invoiceId, TODAY)).rejects.toThrow('Missing POD');

      const { data: file } = await admin
        .from('files')
        .insert({
          company_id: carrier.companyId,
          storage_path: `${carrier.companyId}/${load.id}-pod.pdf`,
          mime: 'application/pdf',
          size_bytes: 1024,
        })
        .select('id')
        .single();

      const document = await admin.from('documents').insert({
        company_id: carrier.companyId,
        file_id: file!.id,
        kind: 'pod',
        load_id: load.id,
        extraction_status: 'confirmed',
      });
      if (document.error) throw new Error(`document: ${document.error.message}`);

      const after = await getInvoice(ctx, invoiceId, TODAY);
      expect(after?.invoice.blockedReason).toBeNull();
    } finally {
      await requirePaper([]);
    }
  }, 120_000);
});
