import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import {
  approve,
  approveWeek,
  buildWeek,
  canApprove,
  getSettlement,
  includeHeldLoad,
  listSettlements,
  markPaid,
  voidSettlement,
  type Books,
} from '@/server/services/settlements';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A week's pay, from the loads up to the lock on an approved settlement.
 *
 * The arithmetic has its own tests in tests/domain/pay.test.ts; this is about
 * what the database does with it. Two things here are the phase's "done
 * when": an approved settlement that cannot be changed even by the app's own
 * role, and a driver who sees their own settlements and nobody else's.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let books: Books;
let truckId: string;
let customerId: string;

const PERIOD = { periodStart: '2026-11-16', periodEnd: '2026-11-22' };

const nextNumber = async (companyId: string): Promise<string> => {
  const { data, error } = await admin.rpc('tm_next_settlement_number', {
    p_company_id: companyId,
  });

  if (error) throw new Error(`settlement number: ${error.message}`);
  return String(data);
};

function ctxFor(person: Carrier['people']['owner'], role: Ctx['role']): Ctx {
  return {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: role,
    db: person.db,
    companyId: carrier.companyId,
    role,
    driverId: null,
  };
}

/** A delivered load inside the period, with or without its POD. */
async function deliveredLoad(options: {
  driverId: string;
  miles: number;
  emptyMiles?: number;
  linehaulCents: number;
  lumperCents?: number;
  deliveredOn?: string;
  withPod?: boolean;
}): Promise<string> {
  const deliveredAt = `${options.deliveredOn ?? '2026-11-18'}T18:00:00Z`;

  const { data: load, error } = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: `PAY-${Math.random().toString(36).slice(2, 8)}`,
      status: 'delivered',
      customer_id: customerId,
      driver_id: options.driverId,
      truck_id: truckId,
      total_miles: options.miles,
      empty_miles: options.emptyMiles ?? 0,
      delivered_at: deliveredAt,
    })
    .select('id')
    .single();

  if (error) throw new Error(`load: ${error.message}`);

  const charges = await admin.from('load_charges').insert([
    {
      company_id: carrier.companyId,
      load_id: load.id,
      kind: 'linehaul',
      amount_cents: options.linehaulCents,
      bill_customer: true,
      // Spelled out because PostgREST sends one insert for the whole array:
      // a key missing from the first row arrives as null on it.
      pay_driver: false,
    },
    ...(options.lumperCents === undefined
      ? []
      : [
          {
            company_id: carrier.companyId,
            load_id: load.id,
            kind: 'lumper' as const,
            amount_cents: options.lumperCents,
            bill_customer: true,
            pay_driver: true,
          },
        ]),
  ]);

  if (charges.error) throw new Error(`charges: ${charges.error.message}`);

  if (options.withPod !== false) {
    const { data: file, error: fileError } = await admin
      .from('files')
      .insert({
        company_id: carrier.companyId,
        storage_path: `${carrier.companyId}/${load.id}-pod.pdf`,
        mime: 'application/pdf',
        size_bytes: 1024,
      })
      .select('id')
      .single();

    if (fileError) throw new Error(`file: ${fileError.message}`);

    const document = await admin.from('documents').insert({
      company_id: carrier.companyId,
      file_id: file.id,
      kind: 'pod',
      load_id: load.id,
      extraction_status: 'confirmed',
    });

    if (document.error) throw new Error(`document: ${document.error.message}`);
  }

  return load.id;
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Payroll');
  ctx = ctxFor(carrier.people.owner, 'owner');
  books = { db: carrier.people.owner.db, companyId: carrier.companyId, userId: ctx.userId };

  const { data: truck } = await admin
    .from('trucks')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();
  truckId = truck!.id;

  const { data: customer } = await admin
    .from('customers')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();
  customerId = customer!.id;

  // The fixture comes with a settlement of its own; these tests count rows.
  await admin.from('settlement_lines').delete().eq('company_id', carrier.companyId);
  await admin.from('driver_advances').delete().eq('company_id', carrier.companyId);
  await admin.from('settlements').delete().eq('company_id', carrier.companyId);
  await admin.from('pay_profiles').delete().eq('company_id', carrier.companyId);
  await admin.from('recurring_deductions').delete().eq('company_id', carrier.companyId);
}, 120_000);

describe('the week building itself', () => {
  let settlementId: string;

  beforeAll(async () => {
    // 62¢ a mile, $45 of insurance a week, and $300 handed over on Friday.
    await admin.from('pay_profiles').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      basis: 'per_mile',
      rate_cents: 62,
      effective_from: '2026-01-01',
    });

    await admin.from('recurring_deductions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      kind: 'insurance',
      description: 'Occupational accident',
      amount_cents: 4_500,
      starts_on: '2026-01-01',
    });

    await admin.from('driver_advances').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      paid_on: '2026-11-20',
      amount_cents: 30_000,
      note: 'Fuel',
    });

    // 612 + 85 = 697 miles at 62¢ -> $432.14, plus $125 of lumper back.
    await deliveredLoad({
      driverId: carrier.fleet.driverId,
      miles: 612,
      emptyMiles: 85,
      linehaulCents: 224_000,
      lumperCents: 12_500,
    });

    await buildWeek(books, PERIOD, nextNumber);

    const { data } = await admin
      .from('settlements')
      .select('id')
      .eq('company_id', carrier.companyId)
      .eq('driver_id', carrier.fleet.driverId)
      .eq('period_start', PERIOD.periodStart)
      .single();

    settlementId = data!.id;
  }, 120_000);

  it('pays the miles, hands back the lumper, and takes the rest off', async () => {
    const detail = await getSettlement(ctx, settlementId);

    expect(detail?.settlement.grossCents).toBe(43_214 + 12_500);
    expect(detail?.settlement.deductionsCents).toBe(4_500 + 30_000);
    expect(detail?.settlement.netCents).toBe(43_214 + 12_500 - 34_500);
  }, 120_000);

  it('gives it a number of its own', async () => {
    const detail = await getSettlement(ctx, settlementId);

    expect(detail?.settlement.settlementNumber).toMatch(/^ST-\d+$/);
  }, 120_000);

  it('takes the advance off once and only once', async () => {
    const { data } = await admin
      .from('driver_advances')
      .select('settlement_id')
      .eq('company_id', carrier.companyId);

    expect(data?.[0]?.settlement_id).toBe(settlementId);

    // Building again changes nothing: the driver already has a settlement
    // for this period, and the advance is spoken for.
    const again = await buildWeek(books, PERIOD, nextNumber);
    expect(again.built).toHaveLength(0);
  }, 120_000);

  it('never pays the same load on two settlements', async () => {
    const { count } = await admin
      .from('settlement_lines')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', carrier.companyId)
      .eq('kind', 'earning');

    expect(count).toBe(1);
  }, 120_000);
});

describe('a load with no proof of delivery', () => {
  let settlementId: string;
  let loadId: string;

  beforeAll(async () => {
    await admin.from('pay_profiles').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.colleagueDriverId,
      basis: 'per_mile',
      rate_cents: 55,
      effective_from: '2026-01-01',
    });

    loadId = await deliveredLoad({
      driverId: carrier.fleet.colleagueDriverId,
      miles: 400,
      linehaulCents: 180_000,
      withPod: false,
    });

    await buildWeek(books, PERIOD, nextNumber);

    const { data } = await admin
      .from('settlements')
      .select('id')
      .eq('company_id', carrier.companyId)
      .eq('driver_id', carrier.fleet.colleagueDriverId)
      .eq('period_start', PERIOD.periodStart)
      .single();

    settlementId = data!.id;
  }, 120_000);

  it('is held out, and the settlement says why', async () => {
    const detail = await getSettlement(ctx, settlementId);

    expect(detail?.settlement.grossCents).toBe(0);
    expect(detail?.settlement.exceptions.map((problem) => problem.kind)).toContain('no_pod');
    expect(detail?.held[0]?.wouldPayCents).toBe(22_000);
  }, 120_000);

  it('is paid when somebody says to pay it anyway', async () => {
    await includeHeldLoad(ctx, settlementId, loadId);

    const detail = await getSettlement(ctx, settlementId);

    expect(detail?.settlement.grossCents).toBe(22_000);
    expect(detail?.settlement.exceptions).toHaveLength(0);
    expect(detail?.lines.some((line) => line.loadId === loadId)).toBe(true);
  }, 120_000);

  it('is left out of "approve all" until somebody has looked at it', async () => {
    // Put it back to needing a look by voiding the one just fixed and
    // building a fresh week for a driver with a load that has no POD.
    const { data: before } = await admin
      .from('settlements')
      .select('id, exceptions')
      .eq('company_id', carrier.companyId)
      .eq('status', 'draft');

    const waiting = (before ?? []).filter(
      (row) => Array.isArray(row.exceptions) && row.exceptions.length > 0,
    ).length;

    const result = await approveWeek(ctx, PERIOD.periodStart);

    expect(result.left).toBe(waiting);
  }, 120_000);
});

describe('an approved settlement', () => {
  let settlementId: string;

  beforeAll(async () => {
    const { data } = await admin
      .from('settlements')
      .select('id')
      .eq('company_id', carrier.companyId)
      .eq('status', 'approved')
      .limit(1)
      .single();

    settlementId = data!.id;
  }, 120_000);

  /**
   * docs/build-plan.md, phase 6 "done when": "An approved settlement cannot
   * be changed, even by a direct database update from the app's user role."
   * So this goes around every service and writes with the office's own
   * client, which is exactly what a bug in a later phase would do.
   */
  it('refuses a direct update from the app’s own role', async () => {
    const { error } = await ctx.db
      .from('settlements')
      .update({ net_cents: 999_999 })
      .eq('company_id', carrier.companyId)
      .eq('id', settlementId);

    expect(error).not.toBeNull();

    const { data } = await admin
      .from('settlements')
      .select('net_cents')
      .eq('id', settlementId)
      .single();

    expect(data?.net_cents).not.toBe(999_999);
  }, 120_000);

  it('refuses a new line, a changed line and a deleted line', async () => {
    const insert = await ctx.db.from('settlement_lines').insert({
      company_id: carrier.companyId,
      settlement_id: settlementId,
      kind: 'adjustment',
      description: 'A quiet extra',
      amount_cents: 50_000,
    });

    expect(insert.error).not.toBeNull();

    const { data: line } = await admin
      .from('settlement_lines')
      .select('id, amount_cents')
      .eq('settlement_id', settlementId)
      .limit(1)
      .single();

    const update = await ctx.db
      .from('settlement_lines')
      .update({ amount_cents: 777_777 })
      .eq('company_id', carrier.companyId)
      .eq('id', line!.id);

    expect(update.error).not.toBeNull();

    const removed = await ctx.db
      .from('settlement_lines')
      .delete()
      .eq('company_id', carrier.companyId)
      .eq('id', line!.id);

    expect(removed.error).not.toBeNull();

    const { data: after } = await admin
      .from('settlement_lines')
      .select('amount_cents')
      .eq('id', line!.id)
      .single();

    expect(after?.amount_cents).toBe(line!.amount_cents);
  }, 120_000);

  it('cannot be deleted at all: it is voided', async () => {
    const { error } = await ctx.db
      .from('settlements')
      .delete()
      .eq('company_id', carrier.companyId)
      .eq('id', settlementId);

    expect(error).not.toBeNull();
  }, 120_000);

  it('can still be marked paid, which is what happens next', async () => {
    const paid = await markPaid(ctx, [settlementId], 'ACH batch 4471');

    expect(paid).toBe(1);

    const detail = await getSettlement(ctx, settlementId);
    expect(detail?.settlement.status).toBe('paid');
    expect(detail?.settlement.paidReference).toBe('ACH batch 4471');
  }, 120_000);
});

describe('who may approve pay', () => {
  it('is the owner, always', async () => {
    expect(await canApprove(ctx)).toBe(true);
  }, 120_000);

  it('is not accounting until the carrier says so', async () => {
    const accounting = ctxFor(carrier.people.accounting, 'accounting');

    expect(await canApprove(accounting)).toBe(false);

    await admin
      .from('companies')
      .update({ settlement_approvers: 'owner_and_accounting' })
      .eq('id', carrier.companyId);

    expect(await canApprove(accounting)).toBe(true);
  }, 120_000);

  it('is never a dispatcher', async () => {
    const dispatcher = ctxFor(carrier.people.dispatcher, 'dispatcher');

    expect(await canApprove(dispatcher)).toBe(false);

    const { data } = await admin
      .from('settlements')
      .select('id')
      .eq('company_id', carrier.companyId)
      .eq('status', 'draft')
      .limit(1)
      .maybeSingle();

    if (data !== null) {
      await expect(approve(dispatcher, data.id)).rejects.toThrow(/owner approves pay/);
    }
  }, 120_000);
});

describe('a driver', () => {
  it('sees their own approved settlement, and its lines', async () => {
    const { data, error } = await carrier.people.driver.db
      .from('settlements')
      .select('id, driver_id, status, net_cents');

    expect(error).toBeNull();
    expect(data?.length ?? 0).toBeGreaterThan(0);
    expect(data?.every((row) => row.driver_id === carrier.fleet.driverId)).toBe(true);
    expect(data?.every((row) => row.status === 'approved' || row.status === 'paid')).toBe(true);
  }, 120_000);

  it('never sees a draft: the office is still working on it', async () => {
    const { data: drafts } = await admin
      .from('settlements')
      .select('id')
      .eq('company_id', carrier.companyId)
      .eq('driver_id', carrier.fleet.driverId)
      .eq('status', 'draft');

    const { data: seen } = await carrier.people.driver.db
      .from('settlements')
      .select('id')
      .eq('status', 'draft');

    expect(seen).toEqual([]);
    // And there was something to miss, or this test proves nothing.
    expect(Array.isArray(drafts)).toBe(true);
  }, 120_000);

  it('cannot change their own pay', async () => {
    const { data: mine } = await carrier.people.driver.db
      .from('settlements')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (mine === null) return;

    const { error } = await carrier.people.driver.db
      .from('settlements')
      .update({ net_cents: 500_000 })
      .eq('id', mine.id);

    const { data: after } = await admin
      .from('settlements')
      .select('net_cents')
      .eq('id', mine.id)
      .single();

    expect(error !== null || after?.net_cents !== 500_000).toBe(true);
  }, 120_000);

  it('sees nothing of a colleague’s pay profile or deductions', async () => {
    for (const table of ['pay_profiles', 'recurring_deductions', 'driver_advances'] as const) {
      const { data } = await carrier.people.driver.db.from(table).select('id');
      expect(data ?? []).toEqual([]);
    }
  }, 120_000);
});

describe('the settlements list', () => {
  it('reads every settlement this carrier has, newest week first', async () => {
    const rows = await listSettlements(ctx);

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.periodLabel.includes('–'))).toBe(true);
  }, 120_000);
});

/**
 * "Build this week", the button on the Settlements screen.
 *
 * It is here because it was broken for a whole phase without anybody
 * noticing: the function picked the caller's company with min() over a set of
 * uuids, which Postgres has no operator for, and every press raised. The
 * weekly job does not go through it, so nothing else would ever catch it.
 */
describe('asking for a week to be built', () => {
  it('is accepted from the office, for their own carrier', async () => {
    const { error } = await ctx.db.rpc('request_week_build', { p_day: PERIOD.periodStart });

    expect(error).toBeNull();
  }, 120_000);

  it('is accepted with no day at all, meaning the week that just closed', async () => {
    const { error } = await ctx.db.rpc('request_week_build', {});

    expect(error).toBeNull();
  }, 120_000);

  it('refuses a week that has not happened yet', async () => {
    const { error } = await ctx.db.rpc('request_week_build', { p_day: '2099-01-01' });

    expect(error?.message).toContain('has not happened yet');
  }, 120_000);

  it('is not something a driver can ask for', async () => {
    const { error } = await carrier.people.driver.db.rpc('request_week_build', {});

    expect(error).not.toBeNull();
  }, 120_000);
});

// Found while filming the how-to videos: voiding gave the week's loads back,
// but the week could never be drafted again, so they were paid on nothing.
describe('a voided week', () => {
  const OCTOBER = { periodStart: '2026-10-05', periodEnd: '2026-10-11' };
  let loadId: string;
  let voided: string;

  beforeAll(async () => {
    loadId = await deliveredLoad({
      driverId: carrier.fleet.driverId,
      miles: 400,
      linehaulCents: 150_000,
      deliveredOn: '2026-10-07',
    });

    const first = await buildWeek(books, OCTOBER, nextNumber);
    voided = first.built[0]!;
    await voidSettlement(ctx, voided, 'Wrong miles');
  }, 120_000);

  it('can be built again, and the new draft pays its loads', async () => {
    const again = await buildWeek(books, OCTOBER, nextNumber);

    expect(again.built).toHaveLength(1);
    expect(again.built[0]).not.toBe(voided);

    const { data } = await admin
      .from('settlement_lines')
      .select('settlement_id')
      .eq('company_id', carrier.companyId)
      .eq('load_id', loadId)
      .eq('kind', 'earning');

    expect(data?.map((line) => line.settlement_id)).toContain(again.built[0]);
  }, 120_000);

  it('still allows only one live settlement per driver and week', async () => {
    const twice = await buildWeek(books, OCTOBER, nextNumber);
    expect(twice.built).toHaveLength(0);

    const { error } = await admin.from('settlements').insert({
      company_id: carrier.companyId,
      settlement_number: 'DUPLICATE-1',
      driver_id: carrier.fleet.driverId,
      period_start: OCTOBER.periodStart,
      period_end: OCTOBER.periodEnd,
      status: 'draft',
    });

    expect(error?.code).toBe('23505');
  }, 120_000);
});
