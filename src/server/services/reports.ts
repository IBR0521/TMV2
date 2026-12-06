import { csv, dollars, group, line, type Line, type Money } from '@/domain/reports';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { aging } from './billing';
import { listLoads } from './loads';

/**
 * What the business made, four ways.
 *
 * docs/spec/screens.md, row 23: "Profit per load, truck, driver and lane;
 * revenue and cost per mile", each exportable.
 *
 * The per-load figures are the ones the Loads screen already shows — the
 * same service, the same estimate, the same real driver rates and real fuel
 * where a purchase has been matched. Two screens disagreeing about what a
 * load made would make both of them useless, so there is one source.
 *
 * Costs that belong to a truck rather than a load (a tyre, a permit, a
 * repair) are spread across that truck's loads by miles, because that is how
 * they were actually incurred and leaving them out would make every load
 * look better than it was.
 */
export type ReportRow = Line & {
  key: string;
  label: string;
  detail: string | null;
  loads: number;
};

export type Reports = {
  byLoad: ReportRow[];
  byTruck: ReportRow[];
  byDriver: ReportRow[];
  byLane: ReportRow[];
  /** Everything in the window, in one line. */
  total: Line;
  owed: Record<string, number>;
  from: string;
  to: string;
};

export async function reports(ctx: Ctx, from: string, to: string): Promise<Reports> {
  const [loads, fuel, expenses, owed] = await Promise.all([
    listLoads(ctx),
    ctx.db
      .from('fuel_purchases')
      .select('load_id, truck_id, amount_cents')
      .eq('company_id', ctx.companyId)
      .gte('bought_on', from)
      .lte('bought_on', to),
    ctx.db
      .from('expenses')
      .select('load_id, truck_id, amount_cents')
      .eq('company_id', ctx.companyId)
      .gte('spent_on', from)
      .lte('spent_on', to),
    aging(ctx, to),
  ]);

  if (fuel.error) fail(fuel.error, 'The fuel could not be read.');
  if (expenses.error) fail(expenses.error, 'The costs could not be read.');

  // Delivered in the window: a load still on the road has not made anything
  // yet, and counting it would say the week was worse than it was.
  const delivered = loads.filter(
    (load) =>
      load.status === 'delivered' &&
      load.lastDeliveryAt !== null &&
      load.lastDeliveryAt.slice(0, 10) >= from &&
      load.lastDeliveryAt.slice(0, 10) <= to,
  );

  // What each truck spent that was not tied to a load, and how many miles it
  // ran, so the first can be spread over the second.
  const truckMiles = new Map<string, number>();
  for (const load of delivered) {
    if (load.truckId === null) continue;
    truckMiles.set(load.truckId, (truckMiles.get(load.truckId) ?? 0) + (load.totalMiles ?? 0));
  }

  const loose = new Map<string, number>();
  for (const row of [...(fuel.data ?? []), ...(expenses.data ?? [])]) {
    if (row.load_id !== null || row.truck_id === null) continue;
    loose.set(row.truck_id, (loose.get(row.truck_id) ?? 0) + row.amount_cents);
  }

  const onLoad = new Map<string, number>();
  for (const row of [...(fuel.data ?? []), ...(expenses.data ?? [])]) {
    if (row.load_id === null) continue;
    onLoad.set(row.load_id, (onLoad.get(row.load_id) ?? 0) + row.amount_cents);
  }

  const rows = delivered.map((load) => {
    const miles = (load.totalMiles ?? 0) + (load.emptyMiles ?? 0);
    const fleetMiles = load.truckId === null ? 0 : (truckMiles.get(load.truckId) ?? 0);

    // This load's share of what its truck spent away from any load.
    const share =
      load.truckId === null || fleetMiles === 0
        ? 0
        : Math.round(((loose.get(load.truckId) ?? 0) * (load.totalMiles ?? 0)) / fleetMiles);

    const money: Money = {
      revenueCents: load.estimate.revenueCents,
      driverCents: load.estimate.driverCents,
      fuelCents: load.estimate.fuelCents,
      otherCents: (onLoad.get(load.id) ?? 0) + share,
    };

    return { load, miles, money };
  });

  const asRow = (
    key: string,
    label: string,
    detail: string | null,
    figures: Line,
    loadCount: number,
  ): ReportRow => ({ key, label, detail, ...figures, loads: loadCount });

  const countBy = <K extends string>(keyOf: (row: (typeof rows)[number]) => K): Map<K, number> => {
    const counted = new Map<K, number>();
    for (const row of rows) {
      const key = keyOf(row);
      counted.set(key, (counted.get(key) ?? 0) + 1);
    }
    return counted;
  };

  const byLoad = rows.map((row) =>
    asRow(
      row.load.id,
      `#${row.load.loadNumber}`,
      [row.load.customerName, row.load.from, row.load.to].filter((part) => part !== null).join(' · '),
      line(row.money, row.miles),
      1,
    ),
  );

  const truckKey = (row: (typeof rows)[number]): string => row.load.truckUnit ?? 'No truck';
  const truckCounts = countBy(truckKey);
  const byTruck = [
    ...group(rows.map((row) => ({ key: truckKey(row), money: row.money, miles: row.miles }))),
  ].map(([unit, figures]) =>
    asRow(unit, unit === 'No truck' ? unit : `Unit ${unit}`, null, figures, truckCounts.get(unit) ?? 0),
  );

  const driverKey = (row: (typeof rows)[number]): string => row.load.driverName ?? 'No driver';
  const driverCounts = countBy(driverKey);
  const byDriver = [
    ...group(rows.map((row) => ({ key: driverKey(row), money: row.money, miles: row.miles }))),
  ].map(([name, figures]) => asRow(name, name, null, figures, driverCounts.get(name) ?? 0));

  const laneKey = (row: (typeof rows)[number]): string =>
    `${row.load.from ?? '—'} → ${row.load.to ?? '—'}`;
  const laneCounts = countBy(laneKey);
  const byLane = [
    ...group(rows.map((row) => ({ key: laneKey(row), money: row.money, miles: row.miles }))),
  ].map(([lane, figures]) => asRow(lane, lane, null, figures, laneCounts.get(lane) ?? 0));

  const everything = rows.reduce<{ money: Money; miles: number }>(
    (held, row) => ({
      money: {
        revenueCents: held.money.revenueCents + row.money.revenueCents,
        driverCents: held.money.driverCents + row.money.driverCents,
        fuelCents: held.money.fuelCents + row.money.fuelCents,
        otherCents: held.money.otherCents + row.money.otherCents,
      },
      miles: held.miles + row.miles,
    }),
    { money: { revenueCents: 0, driverCents: 0, fuelCents: 0, otherCents: 0 }, miles: 0 },
  );

  const biggestFirst = (a: ReportRow, b: ReportRow): number => b.profitCents - a.profitCents;

  return {
    byLoad,
    byTruck: byTruck.sort(biggestFirst),
    byDriver: byDriver.sort(biggestFirst),
    byLane: byLane.sort(biggestFirst),
    total: line(everything.money, everything.miles),
    owed,
    from,
    to,
  };
}

/** Any of the four tables, as a spreadsheet. */
export function reportCsv(rows: readonly ReportRow[], what: string): string {
  return csv(
    [what, 'Loads', 'Miles', 'Revenue', 'Driver', 'Fuel', 'Other', 'Profit', 'Revenue a mile', 'Profit a mile'],
    rows.map((row) => [
      row.detail === null ? row.label : `${row.label} · ${row.detail}`,
      row.loads,
      row.miles,
      dollars(row.revenueCents),
      dollars(row.driverCents),
      dollars(row.fuelCents),
      dollars(row.otherCents),
      dollars(row.profitCents),
      row.revenuePerMileCents === null ? '' : dollars(row.revenuePerMileCents),
      row.profitPerMileCents === null ? '' : dollars(row.profitPerMileCents),
    ]),
  );
}
