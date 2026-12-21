import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDraft,
  earningForLoad,
  lastClosedWeek,
  periodWords,
  profileOn,
  totals,
  type Advance,
  type Deduction,
  type PaidLoad,
  type PayProfile,
  type PercentBase,
  type PayBasis,
  type SettlementException,
  type SettlementLine,
} from '@/domain/pay';
import type { Ctx } from '../context';
import type { Database } from '../db/database.types';
import { localDateOf, todayInZone } from '../clock';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';
import { buildStatementFor } from './statement';

/**
 * Building a week's settlements, and everything the office does to a draft.
 *
 * Two things call the builder: the weekly job in the worker, and the office
 * when it has just entered the miles that were missing. They must produce the
 * same figures, so there is one implementation and it takes its company from
 * whoever called it — a session in the office, the job payload in the worker —
 * never from user input.
 *
 * The arithmetic is all in src/domain/pay.ts. This gathers the facts, writes
 * the rows, and nothing else.
 */
export type Books = {
  db: SupabaseClient<Database>;
  companyId: string;
  /** Null when the worker is the one building. */
  userId: string | null;
};

export type Period = { periodStart: string; periodEnd: string };

export type CarrierPay = {
  timezone: string;
  weekEndsOn: number;
  percentBase: PercentBase;
};

export async function carrierPay(books: Books): Promise<CarrierPay> {
  const { data, error } = await books.db
    .from('companies')
    .select('timezone, week_ends_on, pay_percent_base')
    .eq('id', books.companyId)
    .single();

  if (error) throw new Error(`companies: ${error.message}`);

  return {
    timezone: data.timezone,
    weekEndsOn: data.week_ends_on,
    percentBase: data.pay_percent_base === 'linehaul_only' ? 'linehaul_only' : 'all_billed',
  };
}

/** The week that has just closed, in this carrier's own zone. */
export async function weekToBuild(books: Books): Promise<Period> {
  const carrier = await carrierPay(books);
  return lastClosedWeek(todayInZone(carrier.timezone), carrier.weekEndsOn);
}

// ---------------------------------------------------------------------------
// The facts a week is built from
// ---------------------------------------------------------------------------
type Facts = {
  loads: PaidLoad[];
  profiles: PayProfile[];
  deductions: Deduction[];
  advances: Advance[];
  carriedInCents: number;
};

/**
 * Everything about one driver's week.
 *
 * `settlementId` is the draft being rebuilt, so the loads already on it are
 * not treated as somebody else's. On a first build it is null.
 */
async function factsFor(
  books: Books,
  driverId: string,
  period: Period,
  carrier: CarrierPay,
  settlementId: string | null,
): Promise<Facts> {
  const { db, companyId } = books;

  // A day either side in UTC, because the period is dates in the carrier's
  // zone and a delivery at 8pm in Los Angeles is tomorrow in UTC.
  const from = new Date(`${period.periodStart}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(`${period.periodEnd}T00:00:00Z`);
  to.setUTCDate(to.getUTCDate() + 2);

  const [loadRows, profileRows, deductionRows, advanceRows, previous] = await Promise.all([
    db
      .from('loads')
      .select('id, load_number, delivered_at, total_miles, empty_miles')
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .eq('status', 'delivered')
      .gte('delivered_at', from.toISOString())
      .lte('delivered_at', to.toISOString()),
    db
      .from('pay_profiles')
      .select('id, basis, rate_cents, percent_bp, minimum_cents, effective_from, effective_to')
      .eq('company_id', companyId)
      .eq('driver_id', driverId),
    db
      .from('recurring_deductions')
      .select('id, kind, description, amount_cents, frequency, starts_on, ends_on')
      .eq('company_id', companyId)
      .eq('driver_id', driverId),
    db
      .from('driver_advances')
      .select('id, paid_on, amount_cents, note, settlement_id')
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .is('voided_at', null)
      .lte('paid_on', period.periodEnd),
    // What last week ended short by. A void settlement never carried
    // anything: it did not happen.
    db
      .from('settlements')
      .select('carried_out_cents')
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .neq('status', 'void')
      .lt('period_end', period.periodStart)
      .order('period_end', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (loadRows.error) throw new Error(`loads: ${loadRows.error.message}`);
  if (profileRows.error) throw new Error(`pay_profiles: ${profileRows.error.message}`);
  if (deductionRows.error) throw new Error(`recurring_deductions: ${deductionRows.error.message}`);
  if (advanceRows.error) throw new Error(`driver_advances: ${advanceRows.error.message}`);
  if (previous.error) throw new Error(`settlements: ${previous.error.message}`);

  // Only the loads that actually fall inside the period once the carrier's
  // own clock is applied.
  const inPeriod = loadRows.data.filter((load) => {
    if (load.delivered_at === null) return false;
    const day = localDateOf(load.delivered_at, carrier.timezone);
    return day >= period.periodStart && day <= period.periodEnd;
  });

  const loadIds = inPeriod.map((load) => load.id);

  const [charges, documents, settled] = await Promise.all([
    loadIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db
          .from('load_charges')
          .select('load_id, kind, amount_cents, bill_customer, pay_driver')
          .eq('company_id', companyId)
          .in('load_id', loadIds),
    loadIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db
          .from('documents')
          .select('load_id, kind, extraction_status')
          .eq('company_id', companyId)
          .in('load_id', loadIds)
          .eq('kind', 'pod'),
    // A load already paid on another settlement is not paid again.
    loadIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db
          .from('settlement_lines')
          .select('load_id, settlement_id, settlements!inner(status)')
          .eq('company_id', companyId)
          .eq('kind', 'earning')
          .in('load_id', loadIds)
          .neq('settlements.status', 'void'),
  ]);

  if (charges.error) throw new Error(`load_charges: ${charges.error.message}`);
  if (documents.error) throw new Error(`documents: ${documents.error.message}`);
  if (settled.error) throw new Error(`settlement_lines: ${settled.error.message}`);

  const paidElsewhere = new Set(
    (settled.data ?? [])
      .filter((row) => row.settlement_id !== settlementId)
      .map((row) => row.load_id)
      .filter((id): id is string => id !== null),
  );

  // A document nobody could read is not a POD a broker will take either.
  const withPod = new Set(
    (documents.data ?? [])
      .filter((row) => row.extraction_status !== 'failed')
      .map((row) => row.load_id)
      .filter((id): id is string => id !== null),
  );

  const loads: PaidLoad[] = inPeriod
    .filter((load) => !paidElsewhere.has(load.id))
    .map((load) => {
      const mine = (charges.data ?? []).filter((charge) => charge.load_id === load.id);

      return {
        loadId: load.id,
        loadNumber: load.load_number,
        deliveredOn: localDateOf(load.delivered_at as string, carrier.timezone),
        loadedMiles: load.total_miles ?? 0,
        emptyMiles: load.empty_miles ?? 0,
        linehaulCents: mine
          .filter((charge) => charge.bill_customer && charge.kind === 'linehaul')
          .reduce((total, charge) => total + charge.amount_cents, 0),
        // Everything else billed, except what the driver is paid back for:
        // taking a percentage of a lumper they are being reimbursed for pays
        // them for it twice.
        otherBilledCents: mine
          .filter(
            (charge) => charge.bill_customer && charge.kind !== 'linehaul' && !charge.pay_driver,
          )
          .reduce((total, charge) => total + charge.amount_cents, 0),
        reimbursedCents: mine
          .filter((charge) => charge.pay_driver)
          .reduce((total, charge) => total + charge.amount_cents, 0),
        hasPod: withPod.has(load.id),
      };
    });

  return {
    loads,
    profiles: profileRows.data.map((row) => ({
      id: row.id,
      basis: row.basis,
      rateCents: row.rate_cents,
      percentBp: row.percent_bp,
      minimumCents: row.minimum_cents,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
    })),
    deductions: deductionRows.data.map((row) => ({
      id: row.id,
      kind: row.kind,
      description: row.description ?? row.kind,
      amountCents: row.amount_cents,
      frequency: row.frequency,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
    })),
    advances: advanceRows.data
      .filter((row) => row.settlement_id === null || row.settlement_id === settlementId)
      .map((row) => ({
        id: row.id,
        paidOn: row.paid_on,
        amountCents: row.amount_cents,
        note: row.note,
      })),
    carriedInCents: previous.data?.carried_out_cents ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Writing a draft
// ---------------------------------------------------------------------------
/**
 * Work the draft out again and write it.
 *
 * Lines the weekly build wrote are replaced; lines a person added by hand —
 * a bonus, a deduction somebody agreed — are kept and counted. That is what
 * makes "enter the miles and build it again" safe to click.
 */
export async function rebuildDraft(books: Books, settlementId: string): Promise<void> {
  const { db, companyId } = books;

  const { data: settlement, error } = await db
    .from('settlements')
    .select('id, driver_id, period_start, period_end, status, hours_worked')
    .eq('company_id', companyId)
    .eq('id', settlementId)
    .single();

  if (error) throw new Error(`settlements: ${error.message}`);
  if (settlement.status !== 'draft') throw new Error('that settlement has been approved');

  const carrier = await carrierPay(books);
  const period = { periodStart: settlement.period_start, periodEnd: settlement.period_end };

  const facts = await factsFor(books, settlement.driver_id, period, carrier, settlementId);

  // Which held-out loads the office has said to pay anyway: they are the ones
  // already carrying a manual earning line.
  const { data: existing, error: lineError } = await db
    .from('settlement_lines')
    .select('id, kind, load_id, description, amount_cents, source')
    .eq('company_id', companyId)
    .eq('settlement_id', settlementId);

  if (lineError) throw new Error(`settlement_lines: ${lineError.message}`);

  const includeAnyway = existing
    .filter((line) => line.source === 'manual' && line.kind === 'earning' && line.load_id !== null)
    .map((line) => line.load_id as string);

  const draft = buildDraft({
    ...period,
    ...facts,
    percentBase: carrier.percentBase,
    hoursWorked: Number(settlement.hours_worked ?? 0),
    includeAnyway,
  });

  // The hand-added lines survive, except the ones that only existed to pay a
  // held-out load: the build has just paid those itself.
  const kept = existing.filter(
    (line) =>
      line.source === 'manual'
      && !(line.kind === 'earning' && line.load_id !== null),
  );

  const { error: cleared } = await db
    .from('settlement_lines')
    .delete()
    .eq('company_id', companyId)
    .eq('settlement_id', settlementId)
    .eq('source', 'auto');

  if (cleared) throw new Error(`settlement_lines: ${cleared.message}`);

  // A load the office said to pay anyway is paid by the build now, so its
  // stand-in line goes.
  const { error: swept } = await db
    .from('settlement_lines')
    .delete()
    .eq('company_id', companyId)
    .eq('settlement_id', settlementId)
    .eq('source', 'manual')
    .eq('kind', 'earning')
    .not('load_id', 'is', null);

  if (swept) throw new Error(`settlement_lines: ${swept.message}`);

  if (draft.lines.length > 0) {
    const { error: written } = await db.from('settlement_lines').insert(
      draft.lines.map((line, index) => ({
        company_id: companyId,
        settlement_id: settlementId,
        kind: line.kind,
        load_id: line.loadId,
        description: line.description,
        amount_cents: line.amountCents,
        seq: index + 1,
        source: 'auto',
        created_by: books.userId,
      })),
    );

    if (written) throw new Error(`settlement_lines: ${written.message}`);
  }

  // The figures count everything on the settlement, hand-added lines and all.
  const all: SettlementLine[] = [
    ...draft.lines,
    ...kept.map((line) => ({
      kind: line.kind,
      loadId: line.load_id,
      description: line.description,
      amountCents: line.amount_cents,
      source: 'manual' as const,
    })),
  ];

  const sums = totals(all, facts.carriedInCents);
  const exceptions: SettlementException[] = [
    ...draft.exceptions.filter((problem) => problem.kind !== 'negative'),
    ...sums.exceptions,
  ];

  const { error: stamped } = await db
    .from('settlements')
    .update({
      gross_cents: sums.grossCents,
      deductions_cents: sums.deductionsCents,
      carried_in_cents: sums.carriedInCents,
      net_cents: sums.netCents,
      carried_out_cents: sums.carriedOutCents,
      exceptions: exceptions as never,
    })
    .eq('company_id', companyId)
    .eq('id', settlementId);

  if (stamped) throw new Error(`settlements: ${stamped.message}`);

  // Advances that landed on this settlement are taken off once and once only.
  // The line says which advance it came from, so this never has to read a
  // figure back out of a description.
  const landed = draft.lines
    .filter((line) => line.kind === 'advance' && typeof line.sourceId === 'string')
    .map((line) => line.sourceId as string);

  if (landed.length > 0) {
    const { error: taken } = await db
      .from('driver_advances')
      .update({ settlement_id: settlementId })
      .eq('company_id', companyId)
      .in('id', landed);

    if (taken) throw new Error(`driver_advances: ${taken.message}`);
  }
}

// ---------------------------------------------------------------------------
// The week
// ---------------------------------------------------------------------------
export type BuiltWeek = {
  period: Period;
  periodLabel: string;
  built: string[];
  /** Drivers who had nothing at all in the period. */
  skipped: number;
  totalNetCents: number;
  needALook: number;
};

/**
 * Build a draft settlement for every driver who worked in the period.
 *
 * Idempotent: a driver who already has a settlement for this period (one
 * that is not void) is left alone, so the job can run twice and an office can click twice (the database
 * says so too, with a unique key). Drivers who did nothing get nothing —
 * a settlement for a week somebody was off is noise on a screen that is
 * supposed to be exceptions first.
 */
export async function buildWeek(
  books: Books,
  period: Period,
  nextNumber: (companyId: string) => Promise<string>,
): Promise<BuiltWeek> {
  const { db, companyId } = books;
  const carrier = await carrierPay(books);

  const { data: drivers, error } = await db
    .from('drivers')
    .select('id, name')
    .eq('company_id', companyId)
    .is('archived_at', null)
    .eq('status', 'active');

  if (error) throw new Error(`drivers: ${error.message}`);

  // A void settlement does not count: voiding gives the week's loads back,
  // and building the week again is how they get paid.
  const { data: already, error: existingError } = await db
    .from('settlements')
    .select('driver_id')
    .eq('company_id', companyId)
    .eq('period_start', period.periodStart)
    .neq('status', 'void');

  if (existingError) throw new Error(`settlements: ${existingError.message}`);

  const have = new Set((already ?? []).map((row) => row.driver_id));

  const built: string[] = [];
  let skipped = 0;
  let totalNetCents = 0;
  let needALook = 0;

  for (const driver of drivers ?? []) {
    if (have.has(driver.id)) {
      skipped += 1;
      continue;
    }

    const facts = await factsFor(books, driver.id, period, carrier, null);

    // Nothing happened for this driver: no loads, no advance outstanding, no
    // balance brought forward. There is nothing to settle.
    if (facts.loads.length === 0 && facts.advances.length === 0 && facts.carriedInCents === 0) {
      skipped += 1;
      continue;
    }

    const settlementNumber = await nextNumber(companyId);

    const { data: settlement, error: insertError } = await db
      .from('settlements')
      .insert({
        company_id: companyId,
        settlement_number: settlementNumber,
        driver_id: driver.id,
        period_start: period.periodStart,
        period_end: period.periodEnd,
        status: 'draft',
      })
      .select('id')
      .single();

    if (insertError) throw new Error(`settlements: ${insertError.message}`);

    await rebuildDraft(books, settlement.id);

    const { data: fresh } = await db
      .from('settlements')
      .select('net_cents, exceptions')
      .eq('company_id', companyId)
      .eq('id', settlement.id)
      .single();

    totalNetCents += fresh?.net_cents ?? 0;
    if (Array.isArray(fresh?.exceptions) && fresh.exceptions.length > 0) needALook += 1;

    built.push(settlement.id);
  }

  return {
    period,
    periodLabel: periodWords(period.periodStart, period.periodEnd),
    built,
    skipped,
    totalNetCents,
    needALook,
  };
}

// ---------------------------------------------------------------------------
// What a held-out load would pay
// ---------------------------------------------------------------------------
/**
 * What including a held-out load by hand is worth, worked out the same way
 * the build would have.
 */
export async function heldLoadEarning(
  books: Books,
  settlementId: string,
  loadId: string,
): Promise<{ cents: number; description: string } | null> {
  const { db, companyId } = books;

  const { data: settlement, error } = await db
    .from('settlements')
    .select('driver_id, period_start, period_end, status')
    .eq('company_id', companyId)
    .eq('id', settlementId)
    .single();

  if (error) throw new Error(`settlements: ${error.message}`);
  if (settlement.status !== 'draft') return null;

  const carrier = await carrierPay(books);
  const facts = await factsFor(
    books,
    settlement.driver_id,
    { periodStart: settlement.period_start, periodEnd: settlement.period_end },
    carrier,
    settlementId,
  );

  const load = facts.loads.find((candidate) => candidate.loadId === loadId);
  if (load === undefined) return null;

  const profile = profileOn(facts.profiles, load.deliveredOn);
  if (profile === null) return null;

  const earning = earningForLoad(load, profile, carrier.percentBase);
  return { cents: earning.cents, description: earning.description };
}

// ---------------------------------------------------------------------------
// What the office sees and does
// ---------------------------------------------------------------------------

/** The office half works through the session, like every other service. */
const booksOf = (ctx: Ctx): Books => ({
  db: ctx.db,
  companyId: ctx.companyId,
  userId: ctx.userId,
});

export type SettlementRow = {
  id: string;
  settlementNumber: string;
  driverId: string;
  driverName: string;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  status: 'draft' | 'approved' | 'paid' | 'void';
  grossCents: number;
  deductionsCents: number;
  netCents: number;
  carriedOutCents: number;
  exceptions: SettlementException[];
};

function exceptionsOf(value: unknown): SettlementException[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is SettlementException =>
      typeof entry === 'object' && entry !== null && 'kind' in entry && 'words' in entry,
  );
}

export async function listSettlements(ctx: Ctx, periodStart?: string): Promise<SettlementRow[]> {
  let query = ctx.db
    .from('settlements')
    .select('id, settlement_number, driver_id, period_start, period_end, status, gross_cents, deductions_cents, net_cents, carried_out_cents, exceptions, drivers(name)')
    .eq('company_id', ctx.companyId)
    .order('period_end', { ascending: false })
    .order('settlement_number', { ascending: true })
    .limit(400);

  if (periodStart !== undefined) query = query.eq('period_start', periodStart);

  const { data, error } = await query;
  if (error) fail(error, 'The settlements could not be read.');

  return data.map((row) => ({
    id: row.id,
    settlementNumber: row.settlement_number,
    driverId: row.driver_id,
    driverName: row.drivers?.name ?? 'Driver',
    periodStart: row.period_start,
    periodEnd: row.period_end,
    periodLabel: periodWords(row.period_start, row.period_end),
    status: row.status,
    grossCents: row.gross_cents,
    deductionsCents: row.deductions_cents,
    netCents: row.net_cents,
    carriedOutCents: row.carried_out_cents,
    exceptions: exceptionsOf(row.exceptions),
  }));
}

export type SettlementLineRow = {
  id: string;
  kind: SettlementLine['kind'];
  loadId: string | null;
  loadNumber: string | null;
  description: string;
  amountCents: number;
  source: 'auto' | 'manual';
};

export type HeldLoad = {
  loadId: string;
  loadNumber: string;
  words: string;
  wouldPayCents: number;
};

export type SettlementDetail = {
  settlement: SettlementRow & {
    carriedInCents: number;
    hoursWorked: number;
    basis: string | null;
    approvedAt: string | null;
    paidAt: string | null;
    paidReference: string | null;
    voidReason: string | null;
    /** The pay statement PDF, filed when it was approved. */
    hasStatement: boolean;
  };
  lines: SettlementLineRow[];
  held: HeldLoad[];
};

export async function getSettlement(ctx: Ctx, settlementId: string): Promise<SettlementDetail | null> {
  const { data, error } = await ctx.db
    .from('settlements')
    .select('id, settlement_number, driver_id, period_start, period_end, status, gross_cents, deductions_cents, net_cents, carried_in_cents, carried_out_cents, hours_worked, exceptions, approved_at, paid_at, paid_reference, void_reason, statement_path, drivers(name)')
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .maybeSingle();

  if (error) fail(error, 'That settlement could not be read.');
  if (data === null) return null;

  const [lines, profile] = await Promise.all([
    ctx.db
      .from('settlement_lines')
      .select('id, kind, load_id, description, amount_cents, source, seq, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .eq('settlement_id', settlementId)
      .order('seq', { ascending: true }),
    ctx.db
      .from('pay_profiles')
      .select('basis')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', data.driver_id)
      .lte('effective_from', data.period_end)
      .order('effective_from', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (lines.error) fail(lines.error, 'That settlement’s lines could not be read.');

  const exceptions = exceptionsOf(data.exceptions);

  // What including a held-out load by hand would pay, so the office is not
  // approving a figure it cannot see first.
  const held: HeldLoad[] = [];

  for (const problem of exceptions) {
    if (problem.kind !== 'no_pod' || problem.loadId === null) continue;

    const earning = await heldLoadEarning(booksOf(ctx), settlementId, problem.loadId);
    const { data: load } = await ctx.db
      .from('loads')
      .select('load_number')
      .eq('company_id', ctx.companyId)
      .eq('id', problem.loadId)
      .maybeSingle();

    held.push({
      loadId: problem.loadId,
      loadNumber: load?.load_number ?? '',
      words: problem.words,
      wouldPayCents: earning?.cents ?? 0,
    });
  }

  return {
    settlement: {
      id: data.id,
      settlementNumber: data.settlement_number,
      driverId: data.driver_id,
      driverName: data.drivers?.name ?? 'Driver',
      periodStart: data.period_start,
      periodEnd: data.period_end,
      periodLabel: periodWords(data.period_start, data.period_end),
      status: data.status,
      grossCents: data.gross_cents,
      deductionsCents: data.deductions_cents,
      netCents: data.net_cents,
      carriedInCents: data.carried_in_cents,
      carriedOutCents: data.carried_out_cents,
      hoursWorked: Number(data.hours_worked ?? 0),
      basis: profile.data?.basis ?? null,
      exceptions,
      approvedAt: data.approved_at,
      paidAt: data.paid_at,
      paidReference: data.paid_reference,
      voidReason: data.void_reason,
      hasStatement: data.statement_path !== null,
    },
    lines: lines.data.map((line) => ({
      id: line.id,
      kind: line.kind,
      loadId: line.load_id,
      loadNumber: line.loads?.load_number ?? null,
      description: line.description,
      amountCents: line.amount_cents,
      source: line.source === 'manual' ? 'manual' : 'auto',
    })),
    held,
  };
}

// ---------------------------------------------------------------------------
// Changing a draft
// ---------------------------------------------------------------------------
async function draftOrRefuse(ctx: Ctx, settlementId: string): Promise<{ driverId: string }> {
  const { data, error } = await ctx.db
    .from('settlements')
    .select('status, driver_id')
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .maybeSingle();

  if (error) fail(error, 'That settlement could not be read.');
  if (data === null) throw new ActionError('That settlement is no longer there.');

  if (data.status !== 'draft') {
    throw new ActionError(
      'That settlement has been approved. Put the correction on the next one.',
    );
  }

  return { driverId: data.driver_id };
}

export type LineInput = {
  settlementId: string;
  kind: 'earning' | 'deduction' | 'reimbursement' | 'adjustment';
  description: string;
  /** Always positive from the screen; the sign comes from the kind. */
  amountCents: number;
};

/**
 * A bonus somebody agreed, or a deduction nobody set up in advance.
 *
 * The sign is decided here rather than typed: an office typing "-45.00" into
 * a box is one keystroke away from paying a driver $45 more instead of $45
 * less.
 */
export async function addLine(ctx: Ctx, input: LineInput): Promise<void> {
  await draftOrRefuse(ctx, input.settlementId);

  const signed =
    input.kind === 'deduction' ? -Math.abs(input.amountCents) : Math.abs(input.amountCents);

  const { data: last } = await ctx.db
    .from('settlement_lines')
    .select('seq')
    .eq('company_id', ctx.companyId)
    .eq('settlement_id', input.settlementId)
    .order('seq', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await ctx.db.from('settlement_lines').insert({
    company_id: ctx.companyId,
    settlement_id: input.settlementId,
    kind: input.kind,
    description: input.description,
    amount_cents: signed,
    seq: (last?.seq ?? 0) + 1,
    source: 'manual',
    created_by: ctx.userId,
  });

  if (error) fail(error, 'That line could not be added.');

  await retotal(ctx, input.settlementId);

  await audit.record(ctx, {
    action: 'settlement.line_added',
    subjectType: 'settlement',
    subjectId: input.settlementId,
    after: { kind: input.kind, description: input.description, amountCents: signed },
  });
}

export async function removeLine(ctx: Ctx, lineId: string): Promise<void> {
  const { data: line, error } = await ctx.db
    .from('settlement_lines')
    .select('id, settlement_id, kind, description, amount_cents, source')
    .eq('company_id', ctx.companyId)
    .eq('id', lineId)
    .maybeSingle();

  if (error) fail(error, 'That line could not be read.');
  if (line === null) throw new ActionError('That line is no longer there.');

  await draftOrRefuse(ctx, line.settlement_id);

  if (line.source !== 'manual') {
    throw new ActionError(
      'That line came from the week itself. Change what it is made of, then build the week again.',
    );
  }

  const { error: removed } = await ctx.db
    .from('settlement_lines')
    .delete()
    .eq('company_id', ctx.companyId)
    .eq('id', lineId);

  if (removed) fail(removed, 'That line could not be removed.');

  await retotal(ctx, line.settlement_id);

  await audit.record(ctx, {
    action: 'settlement.line_removed',
    subjectType: 'settlement',
    subjectId: line.settlement_id,
    before: { description: line.description, amountCents: line.amount_cents },
  });
}

/** Add the figures up again after a hand-made change. */
async function retotal(ctx: Ctx, settlementId: string): Promise<void> {
  const [lines, settlement] = await Promise.all([
    ctx.db
      .from('settlement_lines')
      .select('kind, load_id, description, amount_cents, source')
      .eq('company_id', ctx.companyId)
      .eq('settlement_id', settlementId),
    ctx.db
      .from('settlements')
      .select('carried_in_cents, exceptions')
      .eq('company_id', ctx.companyId)
      .eq('id', settlementId)
      .single(),
  ]);

  if (lines.error) fail(lines.error, 'That settlement could not be totalled.');
  if (settlement.error) fail(settlement.error, 'That settlement could not be read.');

  const sums = totals(
    lines.data.map((line) => ({
      kind: line.kind,
      loadId: line.load_id,
      description: line.description,
      amountCents: line.amount_cents,
      source: line.source === 'manual' ? 'manual' : 'auto',
    })),
    settlement.data.carried_in_cents,
  );

  // The "ends short" exception is the only one that depends on the figures,
  // so it is the only one recomputed here.
  const kept = exceptionsOf(settlement.data.exceptions).filter(
    (problem) => problem.kind !== 'negative',
  );

  const { error } = await ctx.db
    .from('settlements')
    .update({
      gross_cents: sums.grossCents,
      deductions_cents: sums.deductionsCents,
      net_cents: sums.netCents,
      carried_out_cents: sums.carriedOutCents,
      exceptions: [...kept, ...sums.exceptions] as never,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId);

  if (error) fail(error, 'That settlement could not be totalled.');
}

/** Pay a load that was held out for want of a POD. */
export async function includeHeldLoad(
  ctx: Ctx,
  settlementId: string,
  loadId: string,
): Promise<void> {
  await draftOrRefuse(ctx, settlementId);

  const earning = await heldLoadEarning(booksOf(ctx), settlementId, loadId);
  if (earning === null) throw new ActionError('That load cannot be paid on this settlement.');

  const { error } = await ctx.db.from('settlement_lines').insert({
    company_id: ctx.companyId,
    settlement_id: settlementId,
    kind: 'earning',
    load_id: loadId,
    description: earning.description,
    amount_cents: earning.cents,
    seq: 999,
    source: 'manual',
    created_by: ctx.userId,
  });

  if (error) fail(error, 'That load could not be added.');

  // The rebuild pays it properly and takes the stand-in line away.
  await rebuildDraft(booksOf(ctx), settlementId);

  await audit.record(ctx, {
    action: 'settlement.load_included',
    subjectType: 'settlement',
    subjectId: settlementId,
    after: { loadId, amountCents: earning.cents },
  });
}

/** An hourly driver's hours, typed by the office. */
export async function setHours(ctx: Ctx, settlementId: string, hours: number): Promise<void> {
  await draftOrRefuse(ctx, settlementId);

  const { error } = await ctx.db
    .from('settlements')
    .update({ hours_worked: hours })
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId);

  if (error) fail(error, 'Those hours could not be saved.');

  await rebuildDraft(booksOf(ctx), settlementId);

  await audit.record(ctx, {
    action: 'settlement.hours_set',
    subjectType: 'settlement',
    subjectId: settlementId,
    after: { hours },
  });
}

/** Work the week out again, after the miles or the pay profile were fixed. */
export async function rebuild(ctx: Ctx, settlementId: string): Promise<void> {
  await draftOrRefuse(ctx, settlementId);
  await rebuildDraft(booksOf(ctx), settlementId);
}

/**
 * Ask the worker to build a week: the one that has just closed, or the one
 * containing a day the office picked.
 */
export async function requestWeekBuild(ctx: Ctx, day?: string): Promise<void> {
  const { error } = await ctx.db.rpc('request_week_build', { p_day: day ?? undefined });
  if (error) fail(error, 'The week could not be built just now.');
}

// ---------------------------------------------------------------------------
// Approving, and what comes after
// ---------------------------------------------------------------------------
/**
 * Who may approve pay is the carrier's own decision (build plan, step 5).
 * The owner always may; accounting may if the carrier says so.
 */
export async function canApprove(ctx: Ctx): Promise<boolean> {
  if (ctx.role === 'owner') return true;
  if (ctx.role !== 'accounting') return false;

  const { data, error } = await ctx.db
    .from('companies')
    .select('settlement_approvers')
    .eq('id', ctx.companyId)
    .single();

  if (error) fail(error, 'That setting could not be read.');
  return data.settlement_approvers === 'owner_and_accounting';
}

export async function approve(ctx: Ctx, settlementId: string): Promise<void> {
  if (!(await canApprove(ctx))) {
    throw new ActionError('Only the owner approves pay at this carrier.');
  }

  await draftOrRefuse(ctx, settlementId);

  const { error } = await ctx.db
    .from('settlements')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      approved_by: ctx.userId,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .eq('status', 'draft');

  if (error) fail(error, 'That settlement could not be approved.');

  // The statement is built now, because this is the moment the figures stop
  // moving: an approved settlement cannot be changed, so a stored PDF can
  // never disagree with the rows it came from.
  await buildStatementFor(ctx, settlementId);

  await audit.record(ctx, {
    action: 'settlement.approved',
    subjectType: 'settlement',
    subjectId: settlementId,
    before: { status: 'draft' },
    after: { status: 'approved' },
  });
}

/**
 * Approve the whole week (flows.md, flow 4, click 2).
 *
 * A settlement still carrying an exception is left alone and reported back:
 * "approve all" means the ones somebody has looked at, not the ones nobody
 * has.
 */
export async function approveWeek(
  ctx: Ctx,
  periodStart: string,
): Promise<{ approved: number; left: number }> {
  if (!(await canApprove(ctx))) {
    throw new ActionError('Only the owner approves pay at this carrier.');
  }

  const drafts = await listSettlements(ctx, periodStart);

  let approved = 0;
  let left = 0;

  for (const settlement of drafts) {
    if (settlement.status !== 'draft') continue;

    if (settlement.exceptions.length > 0) {
      left += 1;
      continue;
    }

    await approve(ctx, settlement.id);
    approved += 1;
  }

  return { approved, left };
}

export async function markPaid(
  ctx: Ctx,
  settlementIds: readonly string[],
  reference: string | null,
): Promise<number> {
  if (settlementIds.length === 0) return 0;

  const { data, error } = await ctx.db
    .from('settlements')
    .update({
      status: 'paid',
      paid_at: new Date().toISOString(),
      paid_by: ctx.userId,
      paid_reference: reference,
    })
    .eq('company_id', ctx.companyId)
    .in('id', settlementIds)
    .eq('status', 'approved')
    .select('id');

  if (error) fail(error, 'Those settlements could not be marked paid.');

  for (const row of data ?? []) {
    await audit.record(ctx, {
      action: 'settlement.paid',
      subjectType: 'settlement',
      subjectId: row.id,
      after: { reference },
    });
  }

  return (data ?? []).length;
}

export async function voidSettlement(
  ctx: Ctx,
  settlementId: string,
  reason: string,
): Promise<void> {
  const { data, error } = await ctx.db
    .from('settlements')
    .update({ status: 'void', void_reason: reason })
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .neq('status', 'void')
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That settlement could not be voided.');
  if (data === null) throw new ActionError('That settlement is already void.');

  // Its advances go back in the pot: they have not been taken off anything.
  await ctx.db
    .from('driver_advances')
    .update({ settlement_id: null })
    .eq('company_id', ctx.companyId)
    .eq('settlement_id', settlementId);

  await audit.record(ctx, {
    action: 'settlement.voided',
    subjectType: 'settlement',
    subjectId: settlementId,
    after: { reason },
  });
}

// ---------------------------------------------------------------------------
// The bank
// ---------------------------------------------------------------------------
/** One field of a CSV, quoted so a comma in a name cannot shift a column. */
function csvField(value: string | number): string {
  const text = String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * The pay run as a CSV, for the bank or a payroll provider.
 *
 * docs/build-plan.md, phase 6 step 8. Plain columns, not any provider's own
 * format: every one of them differs, nobody has asked for a particular one,
 * and a carrier can map plain columns into whatever their bank wants in a
 * minute. The money leaves the bank, not TruckMates.
 *
 * Approved and not yet paid, which is exactly the list somebody is about to
 * pay. Marking them paid afterwards is a separate click, because the transfer
 * can fail and the record should say what really happened.
 */
export async function payRunCsv(ctx: Ctx, periodStart?: string): Promise<string> {
  const rows = (await listSettlements(ctx, periodStart)).filter(
    (row) => row.status === 'approved',
  );

  const header = [
    'Settlement',
    'Driver',
    'Period start',
    'Period end',
    'Gross',
    'Deductions',
    'Net',
  ];

  const lines = [
    header.map(csvField).join(','),
    ...rows.map((row) =>
      [
        csvField(row.settlementNumber),
        csvField(row.driverName),
        csvField(row.periodStart),
        csvField(row.periodEnd),
        csvField((row.grossCents / 100).toFixed(2)),
        csvField((row.deductionsCents / 100).toFixed(2)),
        csvField((row.netCents / 100).toFixed(2)),
      ].join(','),
    ),
  ];

  // A trailing newline: a file without one is a file some tools silently drop
  // the last row of.
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// How a driver is paid
// ---------------------------------------------------------------------------
export type PayProfileRow = {
  id: string;
  basis: PayBasis;
  rateCents: number;
  percentBp: number;
  minimumCents: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  /** True for the one in force today. */
  current: boolean;
};

export type DeductionRow = {
  id: string;
  kind: string;
  description: string;
  amountCents: number;
  frequency: 'weekly' | 'monthly';
  startsOn: string;
  endsOn: string | null;
};

export type AdvanceRow = {
  id: string;
  paidOn: string;
  amountCents: number;
  note: string | null;
  /** Null while it is still waiting to come off a settlement. */
  settlementNumber: string | null;
  voided: boolean;
};

export type DriverPay = {
  profiles: PayProfileRow[];
  deductions: DeductionRow[];
  advances: AdvanceRow[];
};

export async function driverPay(ctx: Ctx, driverId: string, today: string): Promise<DriverPay> {
  const [profiles, deductions, advances] = await Promise.all([
    ctx.db
      .from('pay_profiles')
      .select('id, basis, rate_cents, percent_bp, minimum_cents, effective_from, effective_to, notes')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .order('effective_from', { ascending: false }),
    ctx.db
      .from('recurring_deductions')
      .select('id, kind, description, amount_cents, frequency, starts_on, ends_on')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .order('starts_on', { ascending: false }),
    ctx.db
      .from('driver_advances')
      .select('id, paid_on, amount_cents, note, voided_at, settlements(settlement_number)')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .order('paid_on', { ascending: false })
      .limit(40),
  ]);

  if (profiles.error) fail(profiles.error, 'That driver’s pay could not be read.');
  if (deductions.error) fail(deductions.error, 'That driver’s deductions could not be read.');
  if (advances.error) fail(advances.error, 'That driver’s advances could not be read.');

  return {
    profiles: profiles.data.map((row) => ({
      id: row.id,
      basis: row.basis,
      rateCents: row.rate_cents,
      percentBp: row.percent_bp,
      minimumCents: row.minimum_cents,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      notes: row.notes,
      current: row.effective_from <= today && (row.effective_to === null || row.effective_to >= today),
    })),
    deductions: deductions.data.map((row) => ({
      id: row.id,
      kind: row.kind,
      description: row.description ?? row.kind,
      amountCents: row.amount_cents,
      frequency: row.frequency,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
    })),
    advances: advances.data.map((row) => ({
      id: row.id,
      paidOn: row.paid_on,
      amountCents: row.amount_cents,
      note: row.note,
      settlementNumber: row.settlements?.settlement_number ?? null,
      voided: row.voided_at !== null,
    })),
  };
}

export type PayProfileInput = {
  driverId: string;
  basis: PayBasis;
  rateCents: number;
  percentBp: number;
  minimumCents: number | null;
  effectiveFrom: string;
  notes: string | null;
};

/**
 * Put a driver on a new deal.
 *
 * The one in force is closed the day before the new one starts rather than
 * edited, because a load is paid by the profile in force when it was
 * delivered: rewriting today's rate would rewrite last week's pay with it.
 */
export async function setPayProfile(ctx: Ctx, input: PayProfileInput): Promise<void> {
  const previous = await ctx.db
    .from('pay_profiles')
    .select('id, effective_from')
    .eq('company_id', ctx.companyId)
    .eq('driver_id', input.driverId)
    .is('effective_to', null)
    .maybeSingle();

  if (previous.error) fail(previous.error, 'That driver’s pay could not be read.');

  if (previous.data !== null) {
    if (previous.data.effective_from >= input.effectiveFrom) {
      throw new ActionError(
        'A new deal starts after the one it replaces. Pick a later day.',
      );
    }

    const ends = new Date(`${input.effectiveFrom}T00:00:00Z`);
    ends.setUTCDate(ends.getUTCDate() - 1);

    const { error } = await ctx.db
      .from('pay_profiles')
      .update({ effective_to: ends.toISOString().slice(0, 10) })
      .eq('company_id', ctx.companyId)
      .eq('id', previous.data.id);

    if (error) fail(error, 'The old pay profile could not be closed.');
  }

  const { error } = await ctx.db.from('pay_profiles').insert({
    company_id: ctx.companyId,
    driver_id: input.driverId,
    basis: input.basis,
    rate_cents: input.rateCents,
    percent_bp: input.percentBp,
    minimum_cents: input.minimumCents,
    effective_from: input.effectiveFrom,
    notes: input.notes,
  });

  if (error) fail(error, 'That pay profile could not be saved.');

  await audit.record(ctx, {
    action: 'pay_profile.set',
    subjectType: 'driver',
    subjectId: input.driverId,
    after: {
      basis: input.basis,
      rateCents: input.rateCents,
      percentBp: input.percentBp,
      effectiveFrom: input.effectiveFrom,
    },
  });
}

export type DeductionInput = {
  driverId: string;
  kind: string;
  description: string;
  amountCents: number;
  frequency: 'weekly' | 'monthly';
};

export async function addDeduction(ctx: Ctx, input: DeductionInput): Promise<void> {
  const { error } = await ctx.db.from('recurring_deductions').insert({
    company_id: ctx.companyId,
    driver_id: input.driverId,
    kind: input.kind,
    description: input.description,
    amount_cents: input.amountCents,
    frequency: input.frequency,
  });

  if (error) fail(error, 'That deduction could not be added.');

  await audit.record(ctx, {
    action: 'deduction.added',
    subjectType: 'driver',
    subjectId: input.driverId,
    after: { kind: input.kind, amountCents: input.amountCents, frequency: input.frequency },
  });
}

/** Stop a deduction from the day it is ended, rather than deleting its history. */
export async function endDeduction(ctx: Ctx, deductionId: string, on: string): Promise<void> {
  const { data, error } = await ctx.db
    .from('recurring_deductions')
    .update({ ends_on: on })
    .eq('company_id', ctx.companyId)
    .eq('id', deductionId)
    .select('driver_id, kind')
    .maybeSingle();

  if (error) fail(error, 'That deduction could not be stopped.');
  if (data === null) throw new ActionError('That deduction is no longer there.');

  await audit.record(ctx, {
    action: 'deduction.ended',
    subjectType: 'driver',
    subjectId: data.driver_id,
    after: { kind: data.kind, endsOn: on },
  });
}

export type AdvanceInput = {
  driverId: string;
  paidOn: string;
  amountCents: number;
  note: string | null;
};

/** Money handed over mid-week. It comes off the settlement for that week. */
export async function recordAdvance(ctx: Ctx, input: AdvanceInput): Promise<void> {
  const { error } = await ctx.db.from('driver_advances').insert({
    company_id: ctx.companyId,
    driver_id: input.driverId,
    paid_on: input.paidOn,
    amount_cents: input.amountCents,
    note: input.note,
    created_by: ctx.userId,
  });

  if (error) fail(error, 'That advance could not be recorded.');

  await audit.record(ctx, {
    action: 'advance.recorded',
    subjectType: 'driver',
    subjectId: input.driverId,
    after: { paidOn: input.paidOn, amountCents: input.amountCents },
  });
}

/**
 * An advance recorded by mistake.
 *
 * Voided, never deleted (CLAUDE.md rule 2) — and only while it is still
 * waiting: one that has already come off an approved settlement is part of
 * that settlement now, and the correction goes on the next one.
 */
export async function voidAdvance(ctx: Ctx, advanceId: string, reason: string): Promise<void> {
  const { data: advance, error } = await ctx.db
    .from('driver_advances')
    .select('id, driver_id, settlement_id, amount_cents')
    .eq('company_id', ctx.companyId)
    .eq('id', advanceId)
    .maybeSingle();

  if (error) fail(error, 'That advance could not be read.');
  if (advance === null) throw new ActionError('That advance is no longer there.');

  if (advance.settlement_id !== null) {
    throw new ActionError(
      'That advance is already on a settlement. Put the correction on the next one.',
    );
  }

  const { error: voided } = await ctx.db
    .from('driver_advances')
    .update({ voided_at: new Date().toISOString(), void_reason: reason })
    .eq('company_id', ctx.companyId)
    .eq('id', advanceId);

  if (voided) fail(voided, 'That advance could not be voided.');

  await audit.record(ctx, {
    action: 'advance.voided',
    subjectType: 'driver',
    subjectId: advance.driver_id,
    after: { amountCents: advance.amount_cents, reason },
  });
}
