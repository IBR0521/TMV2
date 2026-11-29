import type { DriverLoad, DriverStop, FactKind } from '@/domain/driver';
import { wallClockOf } from '@/domain/time';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';

/**
 * What the driver app reads and writes.
 *
 * Two functions, and that is the whole server surface of the driver app: the
 * loads a driver is on, and the facts they record. There is no "update a stop"
 * here and there never will be — a driver inserts a fact and the worker puts
 * it on the load (docs/spec/architecture.md, Offline driver app).
 *
 * Everything runs through the driver's own session, so RLS decides what they
 * can see. The service-role key stays in worker/ (CLAUDE.md rule 1).
 */
export type DriverCtx = Ctx & { driverId: string };

export function asDriver(ctx: Ctx): DriverCtx {
  if (ctx.driverId === null) {
    throw new ActionError('This account is not linked to a driver.');
  }
  return { ...ctx, driverId: ctx.driverId };
}

const STOP_COLUMNS =
  'id, load_id, seq, type, facility_id, appt_start, appt_end, timezone, reference, notes, arrived_at, departed_at';

/**
 * The loads this driver is on, newest work first.
 *
 * Delivered loads are included for the day they were delivered, so a driver
 * who taps the last departure still sees the load finish rather than watching
 * it vanish from the screen.
 */
export async function myLoads(ctx: DriverCtx): Promise<DriverLoad[]> {
  const { data: loads, error } = await ctx.db
    .from('loads')
    .select('id, load_number, status')
    .eq('company_id', ctx.companyId)
    .eq('driver_id', ctx.driverId)
    .in('status', ['dispatched', 'in_transit', 'delivered'])
    .order('created_at', { ascending: true });

  if (error) fail(error, 'Your loads could not be read.');
  if (loads.length === 0) return [];

  const loadIds = loads.map((load) => load.id);

  const [stops, facilities] = await Promise.all([
    ctx.db
      .from('load_stops')
      .select(STOP_COLUMNS)
      .eq('company_id', ctx.companyId)
      .in('load_id', loadIds)
      .order('seq', { ascending: true }),
    // Readable only for the docks on this driver's own loads; see the policy
    // facilities_read_on_own_loads.
    ctx.db.from('facilities').select('id, name, address'),
  ]);

  if (stops.error) fail(stops.error, 'Your stops could not be read.');
  if (facilities.error) fail(facilities.error, 'Your stops could not be read.');

  const dockById = new Map(facilities.data.map((row) => [row.id, row] as const));

  const stopsFor = (loadId: string): DriverStop[] =>
    stops.data
      .filter((row) => row.load_id === loadId)
      .map((row) => {
        const dock = row.facility_id === null ? undefined : dockById.get(row.facility_id);
        return {
          id: row.id,
          seq: row.seq,
          type: row.type,
          facilityName: dock?.name ?? null,
          address: dock?.address ?? null,
          // The appointment is stored as an instant and shown as a time at the
          // dock: 08:00 in Memphis is 08:00 to the driver standing in Memphis,
          // whatever zone their phone thinks it is in. The stop carries the
          // dock's zone for exactly this (src/domain/time.ts).
          apptStart: row.appt_start === null ? null : wallClockOf(row.appt_start, row.timezone),
          apptEnd: row.appt_end === null ? null : wallClockOf(row.appt_end, row.timezone),
          timezone: row.timezone,
          reference: row.reference,
          notes: row.notes,
          arrivedAt: row.arrived_at,
          departedAt: row.departed_at,
        };
      });

  return loads
    .filter((load) => load.status !== null)
    .map((load) => ({
      id: load.id,
      loadNumber: load.load_number,
      status: load.status as DriverLoad['status'],
      stops: stopsFor(load.id),
    }));
}

export type IncomingFact = {
  id: string;
  kind: FactKind;
  loadId: string;
  stopId: string | null;
  happenedAt: string;
  payload?: Record<string, unknown>;
};

/**
 * Record what the driver did.
 *
 * Nothing is updated and nothing is overwritten: each fact is inserted, and a
 * fact already there is ignored rather than refused. That is what makes an
 * outbox safe to send twice — a phone that loses the connection after the
 * insert but before the reply retries the whole batch, and the second attempt
 * must be as quiet as the first was.
 *
 * The driver_id is taken from the session, never from the phone. RLS checks it
 * again, and that both the fact and the load belong to this driver.
 */
export async function recordFacts(ctx: DriverCtx, facts: IncomingFact[]): Promise<string[]> {
  if (facts.length === 0) return [];

  const { data, error } = await ctx.db
    .from('driver_facts')
    .upsert(
      facts.map((fact) => ({
        id: fact.id,
        company_id: ctx.companyId,
        driver_id: ctx.driverId,
        load_id: fact.loadId,
        stop_id: fact.stopId,
        kind: fact.kind,
        happened_at: fact.happenedAt,
        payload: (fact.payload ?? {}) as never,
      })),
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .select('id');

  if (error) fail(error, 'That could not be recorded.');

  // The ids we were given, not the ids that were inserted: a fact already on
  // record is as done as one written just now, and the phone should drop both
  // from its outbox.
  return facts.map((fact) => fact.id);
}
