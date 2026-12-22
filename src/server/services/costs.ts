import {
  EXPENSE_CATEGORIES,
  expenseCategoryLabel,
  type ExpenseCategory,
} from '@/domain/expense-kinds';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * What a carrier spends: any cost, and the fuel that IFTA turns on.
 *
 * Fuel is its own table rather than an expense with a note, because a return
 * needs the gallons and the jurisdiction they were pumped in, and a column
 * somebody fills in sometimes is a column nobody can file from.
 *
 * Two flags make a cost somebody's pay: a driver who paid out of pocket gets
 * it back on their settlement, and a cost that is theirs to carry comes off
 * it. Phase 6 does the handing over; this only records which it is.
 */
export { EXPENSE_CATEGORIES, expenseCategoryLabel, type ExpenseCategory };

export type ExpenseRow = {
  id: string;
  category: ExpenseCategory;
  spentOn: string;
  amountCents: number;
  vendor: string | null;
  note: string | null;
  truckId: string | null;
  unit: string | null;
  driverId: string | null;
  driverName: string | null;
  loadId: string | null;
  loadNumber: string | null;
  reimburseDriver: boolean;
  deductDriver: boolean;
  /** Set once it has been handed over on a settlement. */
  settlementNumber: string | null;
};

export async function listExpenses(ctx: Ctx, since?: string): Promise<ExpenseRow[]> {
  let query = ctx.db
    .from('expenses')
    .select('id, category, spent_on, amount_cents, vendor, note, truck_id, driver_id, load_id, reimburse_driver, deduct_driver, trucks(unit_number), drivers(name), loads(load_number), settlements(settlement_number)')
    .eq('company_id', ctx.companyId)
    .order('spent_on', { ascending: false })
    .limit(500);

  if (since !== undefined) query = query.gte('spent_on', since);

  const { data, error } = await query;
  if (error) fail(error, 'The expenses could not be read.');

  return data.map((row) => ({
    id: row.id,
    category: row.category,
    spentOn: row.spent_on,
    amountCents: row.amount_cents,
    vendor: row.vendor,
    note: row.note,
    truckId: row.truck_id,
    unit: row.trucks?.unit_number ?? null,
    driverId: row.driver_id,
    driverName: row.drivers?.name ?? null,
    loadId: row.load_id,
    loadNumber: row.loads?.load_number ?? null,
    reimburseDriver: row.reimburse_driver,
    deductDriver: row.deduct_driver,
    settlementNumber: row.settlements?.settlement_number ?? null,
  }));
}

export type ExpenseInput = {
  id?: string;
  category: ExpenseCategory;
  spentOn: string;
  amountCents: number;
  vendor: string | null;
  note: string | null;
  truckId: string | null;
  driverId: string | null;
  loadId: string | null;
  documentId?: string | null;
  reimburseDriver: boolean;
  deductDriver: boolean;
};

export async function saveExpense(ctx: Ctx, input: ExpenseInput): Promise<string> {
  if (input.reimburseDriver && input.deductDriver) {
    throw new ActionError('A cost is either paid back to the driver or charged to them.');
  }

  if ((input.reimburseDriver || input.deductDriver) && input.driverId === null) {
    throw new ActionError('Say which driver this is paid back to, or charged to.');
  }

  const row = {
    company_id: ctx.companyId,
    category: input.category,
    spent_on: input.spentOn,
    amount_cents: input.amountCents,
    vendor: input.vendor,
    note: input.note,
    truck_id: input.truckId,
    driver_id: input.driverId,
    load_id: input.loadId,
    document_id: input.documentId ?? null,
    reimburse_driver: input.reimburseDriver,
    deduct_driver: input.deductDriver,
  };

  if (input.id === undefined) {
    const { data, error } = await ctx.db
      .from('expenses')
      .insert({ ...row, created_by: ctx.userId })
      .select('id')
      .single();

    if (error) fail(error, 'That cost could not be saved.');

    await audit.record(ctx, {
      action: 'expense.added',
      subjectType: 'expense',
      subjectId: data.id,
      after: { category: input.category, amountCents: input.amountCents },
    });

    return data.id;
  }

  // A cost already handed over on a settlement is part of that settlement
  // now; the correction goes on the next one (CLAUDE.md rule 3).
  const { data: existing } = await ctx.db
    .from('expenses')
    .select('settlement_id')
    .eq('company_id', ctx.companyId)
    .eq('id', input.id)
    .maybeSingle();

  if (existing?.settlement_id != null) {
    throw new ActionError(
      'That cost is already on a settlement. Put the correction on the next one.',
    );
  }

  // A receipt read into this cost stays attached when the cost is corrected
  // by hand: the edit form knows nothing of documents.
  const { document_id: documentId, ...edited } = row;
  const { data, error } = await ctx.db
    .from('expenses')
    .update(input.documentId === undefined ? edited : { ...edited, document_id: documentId })
    .eq('company_id', ctx.companyId)
    .eq('id', input.id)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That cost could not be saved.');
  if (data === null) throw new ActionError('That cost is no longer there.');

  await audit.record(ctx, {
    action: 'expense.changed',
    subjectType: 'expense',
    subjectId: data.id,
    after: { category: input.category, amountCents: input.amountCents },
  });

  return data.id;
}

export async function removeExpense(ctx: Ctx, expenseId: string): Promise<void> {
  const { data: existing } = await ctx.db
    .from('expenses')
    .select('settlement_id, amount_cents, category')
    .eq('company_id', ctx.companyId)
    .eq('id', expenseId)
    .maybeSingle();

  if (existing === null) throw new ActionError('That cost is no longer there.');

  if (existing.settlement_id !== null) {
    throw new ActionError(
      'That cost is already on a settlement. Put the correction on the next one.',
    );
  }

  const { error } = await ctx.db
    .from('expenses')
    .delete()
    .eq('company_id', ctx.companyId)
    .eq('id', expenseId);

  if (error) fail(error, 'That cost could not be removed.');

  await audit.record(ctx, {
    action: 'expense.removed',
    subjectType: 'expense',
    subjectId: expenseId,
    before: { category: existing.category, amountCents: existing.amount_cents },
  });
}

// ---------------------------------------------------------------------------
// Fuel
// ---------------------------------------------------------------------------
export type FuelRow = {
  id: string;
  boughtOn: string;
  state: string;
  gallons: number;
  amountCents: number;
  /** Cents a gallon, worked out rather than stored. */
  centsPerGallon: number;
  truckId: string | null;
  unit: string | null;
  cardUnit: string | null;
  driverName: string | null;
  loadNumber: string | null;
  source: 'import' | 'receipt' | 'manual';
  vendor: string | null;
  reference: string | null;
  /** True when nothing on the fleet matches it yet. */
  unmatched: boolean;
};

export async function listFuel(ctx: Ctx, since?: string): Promise<FuelRow[]> {
  let query = ctx.db
    .from('fuel_purchases')
    .select('id, bought_on, state, gallons, amount_cents, truck_id, card_unit, source, vendor, reference, trucks(unit_number), drivers(name), loads(load_number)')
    .eq('company_id', ctx.companyId)
    .order('bought_on', { ascending: false })
    .limit(1_000);

  if (since !== undefined) query = query.gte('bought_on', since);

  const { data, error } = await query;
  if (error) fail(error, 'The fuel could not be read.');

  return data.map((row) => {
    const gallons = Number(row.gallons);

    return {
      id: row.id,
      boughtOn: row.bought_on,
      state: row.state,
      gallons,
      amountCents: row.amount_cents,
      centsPerGallon: gallons > 0 ? Math.round(row.amount_cents / gallons) : 0,
      truckId: row.truck_id,
      unit: row.trucks?.unit_number ?? null,
      cardUnit: row.card_unit,
      driverName: row.drivers?.name ?? null,
      loadNumber: row.loads?.load_number ?? null,
      source: row.source,
      vendor: row.vendor,
      reference: row.reference,
      unmatched: row.truck_id === null,
    };
  });
}

export type FuelInput = {
  id?: string;
  boughtOn: string;
  state: string;
  gallons: number;
  amountCents: number;
  truckId: string | null;
  driverId: string | null;
  loadId: string | null;
  vendor: string | null;
  reference: string | null;
  source?: 'import' | 'receipt' | 'manual';
  cardUnit?: string | null;
  documentId?: string | null;
};

export async function saveFuel(ctx: Ctx, input: FuelInput): Promise<string> {
  const row = {
    company_id: ctx.companyId,
    bought_on: input.boughtOn,
    state: input.state.toUpperCase(),
    gallons: input.gallons,
    amount_cents: input.amountCents,
    truck_id: input.truckId,
    driver_id: input.driverId,
    load_id: input.loadId,
    document_id: input.documentId ?? null,
    vendor: input.vendor,
    reference: input.reference,
    card_unit: input.cardUnit ?? null,
    source: input.source ?? 'manual',
  };

  if (input.id === undefined) {
    const { data, error } = await ctx.db
      .from('fuel_purchases')
      .insert({ ...row, created_by: ctx.userId })
      .select('id')
      .single();

    if (error) {
      // The unique key on the card's own reference is what stops a file
      // imported twice doubling a carrier's fuel.
      fail(error, 'That purchase is already recorded.');
    }

    return data.id;
  }

  const { data, error } = await ctx.db
    .from('fuel_purchases')
    .update(row)
    .eq('company_id', ctx.companyId)
    .eq('id', input.id)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That purchase could not be saved.');
  if (data === null) throw new ActionError('That purchase is no longer there.');

  return data.id;
}

/** Put an unmatched purchase on a truck, and on a load if one was running. */
export async function matchFuel(
  ctx: Ctx,
  fuelId: string,
  truckId: string,
): Promise<{ loadNumber: string | null }> {
  const { data: fuel, error } = await ctx.db
    .from('fuel_purchases')
    .select('id, bought_on')
    .eq('company_id', ctx.companyId)
    .eq('id', fuelId)
    .maybeSingle();

  if (error) fail(error, 'That purchase could not be read.');
  if (fuel === null) throw new ActionError('That purchase is no longer there.');

  // The load that truck was on that day, where there was one: fuel belongs to
  // a load's cost, and nobody wants to pick it off a list.
  const { data: loads } = await ctx.db
    .from('loads')
    .select('id, load_number, driver_id, delivered_at, dispatched_at')
    .eq('company_id', ctx.companyId)
    .eq('truck_id', truckId)
    .lte('dispatched_at', `${fuel.bought_on}T23:59:59Z`)
    .order('dispatched_at', { ascending: false })
    .limit(5);

  const onThatDay =
    (loads ?? []).find(
      (load) =>
        load.delivered_at === null || load.delivered_at.slice(0, 10) >= fuel.bought_on,
    ) ?? null;

  const { error: matched } = await ctx.db
    .from('fuel_purchases')
    .update({
      truck_id: truckId,
      load_id: onThatDay?.id ?? null,
      driver_id: onThatDay?.driver_id ?? null,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', fuelId);

  if (matched) fail(matched, 'That purchase could not be matched.');

  return { loadNumber: onThatDay?.load_number ?? null };
}

export async function removeFuel(ctx: Ctx, fuelId: string): Promise<void> {
  const { error } = await ctx.db
    .from('fuel_purchases')
    .delete()
    .eq('company_id', ctx.companyId)
    .eq('id', fuelId);

  if (error) fail(error, 'That purchase could not be removed.');
}

// ---------------------------------------------------------------------------
// What a truck costs to run
// ---------------------------------------------------------------------------
export type TruckCost = {
  truckId: string;
  unit: string;
  miles: number;
  fuelCents: number;
  otherCents: number;
  /** What the drivers earned on the loads it delivered, from their settlements. */
  driverCents: number;
  totalCents: number;
  /** Null until there are miles to divide by. */
  centsPerMile: number | null;
};

/**
 * Cost per mile per truck (build plan, phase 7 step 9).
 *
 * Miles are the loads that truck delivered in the window, the same figure
 * the loads screen shows, so the two never disagree.
 *
 * Driver pay is in it. Without it the fleet's cost a mile came out near
 * ninety cents, and anybody who runs trucks knows the real figure is about
 * twice that, so they stopped believing the screen. It is what the drivers'
 * settlements paid for those loads; a load not on a settlement yet adds its
 * miles and no pay until it is.
 */
export async function truckCosts(ctx: Ctx, since: string): Promise<TruckCost[]> {
  const [trucks, loads, fuel, expenses] = await Promise.all([
    ctx.db
      .from('trucks')
      .select('id, unit_number')
      .eq('company_id', ctx.companyId)
      .is('archived_at', null)
      .order('unit_number', { ascending: true }),
    ctx.db
      .from('loads')
      .select('id, truck_id, total_miles, empty_miles')
      .eq('company_id', ctx.companyId)
      .eq('status', 'delivered')
      .gte('delivered_at', `${since}T00:00:00Z`),
    ctx.db
      .from('fuel_purchases')
      .select('truck_id, amount_cents')
      .eq('company_id', ctx.companyId)
      .gte('bought_on', since),
    ctx.db
      .from('expenses')
      .select('truck_id, amount_cents, category')
      .eq('company_id', ctx.companyId)
      .gte('spent_on', since),
  ]);

  if (trucks.error) fail(trucks.error, 'The trucks could not be read.');
  if (loads.error) fail(loads.error, 'The loads could not be read.');
  if (fuel.error) fail(fuel.error, 'The fuel could not be read.');
  if (expenses.error) fail(expenses.error, 'The expenses could not be read.');

  const loadIds = loads.data.map((load) => load.id);
  const earnings =
    loadIds.length === 0
      ? { data: [], error: null }
      : await ctx.db
          .from('settlement_lines')
          .select('load_id, amount_cents, settlements(status)')
          .eq('company_id', ctx.companyId)
          .eq('kind', 'earning')
          .in('load_id', loadIds);

  if (earnings.error) fail(earnings.error, 'The settlements could not be read.');

  const truckOfLoad = new Map(loads.data.map((load) => [load.id, load.truck_id] as const));
  const payByTruck = new Map<string, number>();
  for (const line of earnings.data) {
    if (line.load_id === null || line.settlements?.status === 'void') continue;
    const truckId = truckOfLoad.get(line.load_id);
    if (truckId === undefined || truckId === null) continue;
    payByTruck.set(truckId, (payByTruck.get(truckId) ?? 0) + line.amount_cents);
  }

  return trucks.data.map((truck) => {
    const miles = loads.data
      .filter((load) => load.truck_id === truck.id)
      .reduce((total, load) => total + (load.total_miles ?? 0) + (load.empty_miles ?? 0), 0);

    const fuelCents = fuel.data
      .filter((row) => row.truck_id === truck.id)
      .reduce((total, row) => total + row.amount_cents, 0);

    const otherCents = expenses.data
      .filter((row) => row.truck_id === truck.id)
      .reduce((total, row) => total + row.amount_cents, 0);

    const driverCents = payByTruck.get(truck.id) ?? 0;
    const totalCents = fuelCents + otherCents + driverCents;

    return {
      truckId: truck.id,
      unit: truck.unit_number,
      miles,
      fuelCents,
      otherCents,
      driverCents,
      totalCents,
      centsPerMile: miles > 0 ? Math.round(totalCents / miles) : null,
    };
  });
}
