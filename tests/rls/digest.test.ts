import { beforeAll, describe, expect, it } from 'vitest';
import { buildDigest } from '@/domain/digest';
import { digestFor } from '../../worker/tasks/send-weekly-digest';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The Monday digest, against real rows.
 *
 * docs/build-plan.md, phase 8 "done when": "The Monday digest arrives with
 * correct numbers for a seed company." The week below is written by hand so
 * every figure in the letter can be checked on paper — and so the one thing
 * that matters most is provable: the email quotes the same numbers the
 * Reports screen shows, because it calls the same service.
 *
 * The carrier's week ends on Sunday, so "the Monday of 2026-11-30" means the
 * week of Monday 23 to Sunday 29 November.
 */
const admin: Db = adminDb();

const MONDAY = '2026-11-30';
const WEEK_START = '2026-11-23';
const WEEK_END = '2026-11-29';

let carrier: Carrier;
let ownerEmail: string;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Digest');
  ownerEmail = carrier.people.owner.email;

  // A clean sheet: the fixture carrier comes with a load and an invoice of
  // its own, and this test counts its own.
  await admin.from('payment_allocations').delete().eq('company_id', carrier.companyId);
  await admin.from('factoring_submissions').delete().eq('company_id', carrier.companyId);
  await admin.from('payments').delete().eq('company_id', carrier.companyId);
  await admin.from('invoice_lines').delete().eq('company_id', carrier.companyId);
  await admin.from('invoices').delete().eq('company_id', carrier.companyId);
  await admin.from('settlement_lines').delete().eq('company_id', carrier.companyId);
  await admin.from('settlements').delete().eq('company_id', carrier.companyId);
  await admin.from('load_charges').delete().eq('company_id', carrier.companyId);
  await admin.from('load_stops').delete().eq('company_id', carrier.companyId);
  await admin.from('loads').delete().eq('company_id', carrier.companyId);
  await admin.from('expenses').delete().eq('company_id', carrier.companyId);
  await admin.from('fuel_purchases').delete().eq('company_id', carrier.companyId);
  await admin.from('suggestions').delete().eq('company_id', carrier.companyId);

  const { data: customer } = await admin
    .from('customers')
    .insert({ company_id: carrier.companyId, name: 'Digest Broker' })
    .select('id')
    .single();

  const { data: driver } = await admin
    .from('drivers')
    .insert({ company_id: carrier.companyId, name: 'Pat Doyle' })
    .select('id')
    .single();

  // A delivered load has a driver and a truck on it, and the database says so.
  const { data: truck } = await admin
    .from('trucks')
    .insert({ company_id: carrier.companyId, unit_number: 'D1' })
    .select('id')
    .single();

  // Two delivered inside the week, one delivered after it. The third must not
  // appear: a week's letter is about that week.
  const made = await admin
    .from('loads')
    .insert([
      {
        company_id: carrier.companyId,
        load_number: 'D-1',
        status: 'delivered',
        customer_id: customer!.id,
        driver_id: driver!.id,
        truck_id: truck!.id,
        total_miles: 500,
        empty_miles: 0,
        delivered_at: '2026-11-25T18:00:00Z',
      },
      {
        company_id: carrier.companyId,
        load_number: 'D-2',
        status: 'delivered',
        customer_id: customer!.id,
        driver_id: driver!.id,
        truck_id: truck!.id,
        total_miles: 500,
        empty_miles: 0,
        delivered_at: '2026-11-27T18:00:00Z',
      },
      {
        company_id: carrier.companyId,
        load_number: 'D-3',
        status: 'delivered',
        customer_id: customer!.id,
        driver_id: driver!.id,
        truck_id: truck!.id,
        total_miles: 900,
        empty_miles: 0,
        delivered_at: '2026-12-02T18:00:00Z',
      },
    ])
    .select('id, load_number');
  if (made.error) throw new Error(`loads: ${made.error.message}`);

  // The delivery stop is what the Reports screen counts a load by, so the
  // letter counts it the same way: one source, one answer.
  const dayOf: Record<string, string> = {
    'D-1': '2026-11-25T18:00:00Z',
    'D-2': '2026-11-27T18:00:00Z',
    'D-3': '2026-12-02T18:00:00Z',
  };

  await admin.from('load_stops').insert(
    (made.data ?? []).flatMap((load) => [
      {
        company_id: carrier.companyId,
        load_id: load.id,
        seq: 1,
        type: 'pickup' as const,
        appt_start: '2026-11-24T12:00:00Z',
      },
      {
        company_id: carrier.companyId,
        load_id: load.id,
        seq: 2,
        type: 'delivery' as const,
        appt_start: dayOf[load.load_number]!,
      },
    ]),
  );

  // $2,000 a load, billed.
  await admin.from('load_charges').insert(
    (made.data ?? []).map((load) => ({
      company_id: carrier.companyId,
      load_id: load.id,
      kind: 'linehaul' as const,
      description: 'Linehaul',
      amount_cents: 200_000,
      bill_customer: true,
      pay_driver: false,
    })),
  );

  // Delivered on the last day of the week, so its delivery stop lands in it.
  await admin.from('invoices').insert([
    {
      company_id: carrier.companyId,
      invoice_number: 'D-100',
      customer_id: customer!.id,
      status: 'sent',
      issued_on: '2026-11-26',
      due_on: '2026-12-26',
      subtotal_cents: 200_000,
      total_cents: 200_000,
    },
    {
      company_id: carrier.companyId,
      invoice_number: 'D-101',
      customer_id: customer!.id,
      status: 'sent',
      issued_on: '2026-10-01',
      // Past due by the Monday the letter goes out.
      due_on: '2026-11-01',
      subtotal_cents: 150_000,
      total_cents: 150_000,
    },
  ]);

  await admin.from('payments').insert({
    company_id: carrier.companyId,
    customer_id: customer!.id,
    amount_cents: 90_000,
    received_on: '2026-11-24',
    method: 'check',
    reference: 'CHK-1',
  });

  await admin.from('settlements').insert({
    company_id: carrier.companyId,
    settlement_number: 'D-S1',
    driver_id: driver!.id,
    period_start: WEEK_START,
    period_end: WEEK_END,
    status: 'approved',
    gross_cents: 70_000,
    deductions_cents: 10_000,
    net_cents: 60_000,
  });

  await admin.from('suggestions').insert([
    {
      company_id: carrier.companyId,
      type: 'load.delivered',
      title: 'Invoice D-102 is ready',
      dedupe_key: `digest:a:${carrier.companyId}`,
      action_name: 'acknowledge',
    },
    {
      company_id: carrier.companyId,
      type: 'invoice.overdue',
      title: 'Invoice D-101 is 29 days past due',
      detail: '$1,500',
      dedupe_key: `digest:b:${carrier.companyId}`,
      action_name: 'acknowledge',
    },
    {
      company_id: carrier.companyId,
      type: 'compliance.expiring',
      title: 'Pat Doyle: medical card — 6 days left',
      dedupe_key: `digest:c:${carrier.companyId}`,
      action_name: 'acknowledge',
    },
    {
      company_id: carrier.companyId,
      type: 'maintenance.due',
      title: 'Unit 451: oil change — overdue',
      dedupe_key: `digest:d:${carrier.companyId}`,
      action_name: 'acknowledge',
    },
  ]);
});

describe('the week the letter covers', () => {
  it('is the week that just closed, on the carrier own day', async () => {
    const gathered = await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 0 },
      MONDAY,
    );

    expect(gathered).not.toBeNull();
    expect(gathered!.facts.periodStart).toBe(WEEK_START);
    expect(gathered!.facts.periodEnd).toBe(WEEK_END);
  });

  it('counts the two loads delivered in it, and not the one after', async () => {
    const { facts } = (await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 0 },
      MONDAY,
    ))!;

    expect(facts.delivered).toBe(2);
    expect(facts.miles).toBe(1_000);
    expect(facts.revenueCents).toBe(400_000);
  });

  it('adds up the money that moved', async () => {
    const { facts } = (await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 0 },
      MONDAY,
    ))!;

    expect(facts.invoicedCents).toBe(200_000);
    expect(facts.collectedCents).toBe(90_000);
    expect(facts.driverPayCents).toBe(60_000);
    expect(facts.driversPaid).toBe(1);

    // Both invoices are still out; the October one is past due.
    expect(facts.owedCents).toBe(350_000);
    expect(facts.overdueCents).toBe(150_000);
  });

  it('writes to the owner, once', async () => {
    const { addresses } = (await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 0 },
      MONDAY,
    ))!;

    expect(addresses).toEqual([ownerEmail]);
  });
});

describe('the letter it makes', () => {
  it('puts the overdue invoice first and counts the rest', async () => {
    const { facts } = (await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 0 },
      MONDAY,
    ))!;

    expect(facts.openCards).toBe(4);
    expect(facts.top.map((card) => card.type)).toEqual([
      'invoice.overdue',
      'compliance.expiring',
      'maintenance.due',
    ]);

    const letter = buildDigest(facts);
    expect(letter.body).toContain('Delivered        2 loads, 1,000 miles');
    expect(letter.body).toContain('Revenue          $4,000');
    expect(letter.body).toContain('Still owed       $3,500, of which $1,500 is past due');
    expect(letter.body).toContain('- Invoice D-101 is 29 days past due');
    expect(letter.body).toContain('and 1 more on Today.');
    expect(letter.subject).toContain('2 delivered');
  });
});

describe('a carrier whose week ends on Friday', () => {
  it('gets the week to Friday, not the calendar week', async () => {
    const { facts } = (await digestFor(
      { id: carrier.companyId, name: 'Digest Freight', weekEndsOn: 5 },
      MONDAY,
    ))!;

    expect(facts.periodEnd).toBe('2026-11-27');
    expect(facts.periodStart).toBe('2026-11-21');
  });
});
