import { dueAt, isLate, LATE_GRACE_MINUTES } from '@/domain/deadline';
import { weekContaining } from '@/domain/pay';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { aging, listInvoices } from './billing';

/**
 * The two things on Today besides the inbox: where the week stands, and what
 * every truck is doing.
 *
 * docs/spec/approved-mockups.md, screen 1. The summary strip and the Trucks
 * panel were left until the phases that could fill them honestly existed —
 * loads in 3, invoices in 5 — and every figure here is read from those rows
 * rather than stored anywhere.
 *
 * Nothing on this screen is an estimate. "Late" means an appointment has
 * passed with nobody saying they arrived; it does not mean the truck is not
 * moving, which only the driver app can know.
 */
export type TodaySummary = {
  inTransit: number;
  runningLate: number;
  deliveredThisWeek: number;
  deliveredRevenueCents: number;
  readyToBillCents: number;
  readyToBillLoads: number;
  overdueCents: number;
  overdueInvoices: number;
};

export async function todaySummary(ctx: Ctx, today: string): Promise<TodaySummary> {
  // The carrier's own week, the one their pay runs on (phase 6a), so "this
  // week" means the same thing on Today as it does on a settlement.
  const { data: company, error: companyError } = await ctx.db
    .from('companies')
    .select('week_ends_on')
    .eq('id', ctx.companyId)
    .single();

  if (companyError) fail(companyError, 'This company could not be read.');

  const week = weekContaining(today, company.week_ends_on);

  const [moving, delivered, drafts, invoices, owed, everDelivered] = await Promise.all([
    ctx.db
      .from('loads')
      .select('id')
      .eq('company_id', ctx.companyId)
      .in('status', ['dispatched', 'in_transit']),
    ctx.db
      .from('loads')
      .select('id')
      .eq('company_id', ctx.companyId)
      .eq('status', 'delivered')
      .gte('delivered_at', `${week.periodStart}T00:00:00Z`),
    ctx.db
      .from('invoices')
      .select('id, total_cents')
      .eq('company_id', ctx.companyId)
      .eq('status', 'draft'),
    listInvoices(ctx, today),
    aging(ctx, today),
    ctx.db.from('loads').select('id').eq('company_id', ctx.companyId).eq('status', 'delivered'),
  ]);

  if (everDelivered.error) fail(everDelivered.error, 'The loads could not be read.');

  if (moving.error) fail(moving.error, 'The loads could not be read.');
  if (delivered.error) fail(delivered.error, 'The loads could not be read.');
  if (drafts.error) fail(drafts.error, 'The invoices could not be read.');

  const movingIds = moving.data.map((row) => row.id);
  const deliveredIds = delivered.data.map((row) => row.id);
  const draftIds = drafts.data.map((row) => row.id);

  const everDeliveredIds = everDelivered.data.map((row) => row.id);

  const [lateStops, revenue, draftLines, invoicedLines] = await Promise.all([
    movingIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('load_stops')
          .select('load_id, appt_start, appt_end, arrived_at')
          .eq('company_id', ctx.companyId)
          .in('load_id', movingIds)
          .is('arrived_at', null),
    deliveredIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('load_charges')
          .select('amount_cents')
          .eq('company_id', ctx.companyId)
          .in('load_id', deliveredIds)
          .eq('bill_customer', true),
    draftIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('invoice_lines')
          .select('load_id')
          .eq('company_id', ctx.companyId)
          .in('invoice_id', draftIds),
    // Which delivered loads are on a live invoice at all. The rest were
    // delivered and nobody billed them: ready to bill too, and the ones most
    // likely to be forgotten.
    everDeliveredIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('invoice_lines')
          .select('load_id, invoices(status)')
          .eq('company_id', ctx.companyId)
          .in('load_id', everDeliveredIds),
  ]);

  if (invoicedLines.error) fail(invoicedLines.error, 'The invoices could not be read.');

  const onAnInvoice = new Set(
    invoicedLines.data
      .filter((line) => line.invoices !== null && line.invoices.status !== 'void')
      .map((line) => line.load_id),
  );
  const unbilledIds = everDeliveredIds.filter((id) => !onAnInvoice.has(id));

  const unbilled =
    unbilledIds.length === 0
      ? { data: [], error: null }
      : await ctx.db
          .from('load_charges')
          .select('amount_cents')
          .eq('company_id', ctx.companyId)
          .in('load_id', unbilledIds)
          .eq('bill_customer', true);
  if (unbilled.error) fail(unbilled.error, 'The charges could not be read.');

  if (lateStops.error) fail(lateStops.error, 'The stops could not be read.');
  if (revenue.error) fail(revenue.error, 'The charges could not be read.');
  if (draftLines.error) fail(draftLines.error, 'The invoices could not be read.');

  const overdue = invoices.filter((invoice) => invoice.overdue);

  return {
    inTransit: movingIds.length,
    // Late by the deadline where there is one (src/domain/deadline.ts).
    runningLate: new Set(
      (lateStops.data ?? [])
        .filter((stop) =>
          isLate({ apptStart: stop.appt_start, apptEnd: stop.appt_end, arrivedAt: stop.arrived_at }, new Date()),
        )
        .map((stop) => stop.load_id),
    ).size,
    deliveredThisWeek: deliveredIds.length,
    deliveredRevenueCents: (revenue.data ?? []).reduce(
      (total, charge) => total + charge.amount_cents,
      0,
    ),
    readyToBillCents:
      drafts.data.reduce((total, invoice) => total + invoice.total_cents, 0)
      + unbilled.data.reduce((total, charge) => total + charge.amount_cents, 0),
    readyToBillLoads:
      new Set(
        (draftLines.data ?? [])
          .map((line) => line.load_id)
          .filter((id): id is string => id !== null),
      ).size + unbilledIds.length,
    overdueCents: owed['1-30'] + owed['31-60'] + owed['61-90'] + owed['90+'],
    overdueInvoices: overdue.length,
  };
}

// ---------------------------------------------------------------------------
// What every truck is doing
// ---------------------------------------------------------------------------
export type TruckNow = {
  truckId: string;
  unit: string;
  driverName: string | null;
  /** "In transit", "Available", "45 min late". */
  words: string;
  /** Where it is going, or where the driver is. */
  where: string | null;
  late: boolean;
};

/** "45 min late", "3 h late", "2 days late". */
function lateWords(minutes: number): string {
  if (minutes < 90) return `${Math.max(1, Math.round(minutes))} min late`;
  if (minutes < 60 * 36) return `${Math.round(minutes / 60)} h late`;
  return `${Math.round(minutes / 1_440)} days late`;
}

export async function trucksNow(ctx: Ctx): Promise<TruckNow[]> {
  const [trucks, loads, drivers] = await Promise.all([
    ctx.db
      .from('trucks')
      .select('id, unit_number, status, owner_driver_id')
      .eq('company_id', ctx.companyId)
      .is('archived_at', null)
      .order('unit_number', { ascending: true }),
    ctx.db
      .from('loads')
      .select('id, truck_id, driver_id, status')
      .eq('company_id', ctx.companyId)
      .in('status', ['dispatched', 'in_transit']),
    ctx.db
      .from('drivers')
      .select('id, name, home_location')
      .eq('company_id', ctx.companyId)
      .is('archived_at', null),
  ]);

  if (trucks.error) fail(trucks.error, 'The trucks could not be read.');
  if (loads.error) fail(loads.error, 'The loads could not be read.');
  if (drivers.error) fail(drivers.error, 'The drivers could not be read.');

  const loadIds = loads.data.map((load) => load.id);

  const [stops, facilities] = await Promise.all([
    loadIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('load_stops')
          .select('load_id, seq, facility_id, appt_start, appt_end, arrived_at, departed_at')
          .eq('company_id', ctx.companyId)
          .in('load_id', loadIds)
          .order('seq', { ascending: true }),
    ctx.db
      .from('facilities')
      .select('id, name, address')
      .eq('company_id', ctx.companyId),
  ]);

  if (stops.error) fail(stops.error, 'The stops could not be read.');
  if (facilities.error) fail(facilities.error, 'The facilities could not be read.');

  // The town, as short as a side column can hold: "Memphis, TN" out of
  // "4100 Lamar Avenue, Memphis, TN 38118". A dock's own name and the ZIP
  // belong on the load, not on a glance at the fleet.
  const place = new Map(
    (facilities.data ?? []).map((facility) => {
      const parts = facility.address.split(',').map((part) => part.trim());
      const town = parts.at(-2) ?? null;
      const state = (parts.at(-1) ?? '').match(/^([A-Z]{2})\b/)?.[1] ?? null;

      if (town === null) return [facility.id, facility.name];
      return [facility.id, state === null ? town : `${town}, ${state}`];
    }),
  );

  const driverName = new Map((drivers.data ?? []).map((driver) => [driver.id, driver.name]));
  const driverHome = new Map(
    (drivers.data ?? []).map((driver) => [driver.id, driver.home_location]),
  );

  const now = Date.now();

  return trucks.data.map((truck) => {
    const load = loads.data.find((row) => row.truck_id === truck.id) ?? null;

    if (load === null) {
      // An idle truck still has an owner-operator, where it has one; a
      // company truck simply has nobody on it today.
      const owner = truck.owner_driver_id;

      return {
        truckId: truck.id,
        unit: truck.unit_number,
        driverName: owner === null ? null : driverName.get(owner) ?? null,
        words: truck.status === 'in_shop' ? 'In the shop' : 'Available',
        where: owner === null ? null : driverHome.get(owner) ?? null,
        late: false,
      };
    }

    // The stop it is working on: the first that has not been left.
    const mine = (stops.data ?? []).filter((stop) => stop.load_id === load.id);
    const next = mine.find((stop) => stop.departed_at === null) ?? mine[mine.length - 1] ?? null;

    const where =
      next?.facility_id == null
        ? null
        : place.get(next.facility_id) ?? null;

    // Half an hour of grace. A dock running ten minutes behind is a Tuesday,
    // and a warning that paints the whole fleet orange is one nobody reads
    // (design/KIT.md: orange only for problems).
    // Measured from the deadline, not the start of the window.
    const due = next === null ? null : dueAt({ apptStart: next.appt_start, apptEnd: next.appt_end });
    const past = due !== null && next?.arrived_at === null ? (now - Date.parse(due)) / 60_000 : 0;
    const lateBy = past > LATE_GRACE_MINUTES ? past : 0;

    const name = load.driver_id === null ? null : driverName.get(load.driver_id) ?? null;

    return {
      truckId: truck.id,
      unit: truck.unit_number,
      driverName: name,
      words: lateBy > 0 ? lateWords(lateBy) : load.status === 'in_transit' ? 'In transit' : 'Dispatched',
      where:
        where === null
          ? load.driver_id === null
            ? null
            : driverHome.get(load.driver_id) ?? null
          : where,
      late: lateBy > 0,
    };
  });
}
