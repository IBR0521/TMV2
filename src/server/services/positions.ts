import { randomUUID } from 'node:crypto';
import { type Fix, lastSeen, visitFrom } from '@/domain/geofence';
import { fail } from '../db/errors';
import type { Ctx } from '../context';
import { type DriverCtx, recordFacts } from './driver';

/**
 * Where the truck is, and what that means for the load it is on.
 *
 * Two jobs, and the second is the one worth having. Recording positions is
 * just rows. Reading them against the docks on the load is what stops somebody
 * typing "arrived 08:11" into a screen all day — the geofence produces exactly
 * the fact a driver's thumb produces, so detention, the board and the load
 * moving itself on all work afterwards without knowing the difference.
 *
 * The deciding is in src/domain/geofence.ts, where it can be tested against a
 * day of driving without a database. This is the part that fetches, writes and
 * refuses.
 */

/** A day of driving at one sample every two minutes is about 300. */
export const MOST_AT_ONCE = 500;

/**
 * How far back to look when deciding whether the truck is standing at a dock.
 *
 * Long enough to cover a phone that was out of signal through a whole stop and
 * sent the lot at once; short enough that a week-old fix cannot resurrect a
 * stop that was closed by hand.
 */
const WINDOW_HOURS = 12;

export type Recorded = {
  /** How many of the fixes were new. A resent batch records nothing. */
  kept: number;
  /** The facts the geofence made, if any: ids of arrivals and departures. */
  noticed: string[];
  /**
   * Whether this driver has a load on the go (dispatched or in transit).
   *
   * The installed app keeps tracking with the app closed and after a restart,
   * and this is what tells it to stop: a driver between loads is not the
   * office's to follow. Opening the app with a load on the go starts it again.
   */
  onLoad: boolean;
};

type StopRow = {
  id: string;
  load_id: string;
  seq: number;
  arrived_at: string | null;
  departed_at: string | null;
  facility_id: string | null;
};

export async function record(ctx: DriverCtx, fixes: readonly Fix[]): Promise<Recorded> {
  if (fixes.length === 0) return { kept: 0, noticed: [], onLoad: await onALoad(ctx) };

  const rows = fixes.map((fix) => ({
    company_id: ctx.companyId,
    driver_id: ctx.driverId,
    at: fix.at,
    lat: fix.lat,
    lng: fix.lng,
    accuracy_m: fix.accuracyM ?? null,
    source: 'app' as const,
  }));

  // A phone on a bad connection sends the same batch more than once; the
  // unique index makes that harmless and this makes it silent.
  const { data, error } = await ctx.db
    .from('driver_positions')
    .upsert(rows, { onConflict: 'company_id,driver_id,at', ignoreDuplicates: true })
    .select('id');

  if (error) fail(error, 'That position could not be recorded.');

  const [noticed, onLoad] = await Promise.all([noticeArrivals(ctx), onALoad(ctx)]);
  return { kept: data?.length ?? 0, noticed, onLoad };
}

async function onALoad(ctx: DriverCtx): Promise<boolean> {
  const { count, error } = await ctx.db
    .from('loads')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', ctx.companyId)
    .eq('driver_id', ctx.driverId)
    .in('status', ['dispatched', 'in_transit']);

  if (error) fail(error, 'Your loads could not be read.');
  return (count ?? 0) > 0;
}

/**
 * Read the recent track against the docks on this driver's running loads, and
 * record what it shows.
 *
 * Only stops that are still open are considered. A stop somebody has already
 * marked arrived is settled — a person beats a geofence, always, because the
 * person was there.
 */
async function noticeArrivals(ctx: DriverCtx): Promise<string[]> {
  const { data: company, error: companyError } = await ctx.db
    .from('companies')
    .select('auto_arrive')
    .eq('id', ctx.companyId)
    .single();

  if (companyError) fail(companyError, 'This company could not be read.');
  if (company.auto_arrive !== true) return [];

  const { data: loads, error: loadError } = await ctx.db
    .from('loads')
    .select('id')
    .eq('company_id', ctx.companyId)
    .eq('driver_id', ctx.driverId)
    .in('status', ['dispatched', 'in_transit']);

  if (loadError) fail(loadError, 'Your loads could not be read.');
  if (loads.length === 0) return [];

  const { data: stops, error: stopError } = await ctx.db
    .from('load_stops')
    .select('id, load_id, seq, arrived_at, departed_at, facility_id')
    .eq('company_id', ctx.companyId)
    .in('load_id', loads.map((load) => load.id))
    .order('seq', { ascending: true });

  if (stopError) fail(stopError, 'The stops could not be read.');

  const open = (stops as StopRow[]).filter(
    (stop) => stop.facility_id !== null && stop.departed_at === null,
  );
  if (open.length === 0) return [];

  const places = await facilityPlaces(
    ctx,
    open.map((stop) => stop.facility_id as string),
  );
  if (places.size === 0) return [];

  /*
   * A fact that is written but not yet applied already counts.
   *
   * arrived_at lands on the stop only when the worker applies the fact, and
   * the phone goes on talking in the meantime — every ninety seconds now that
   * a parked truck repeats its last position, which is the whole reason the
   * geofence sees a dwell at all. Reading only the stop row meant a truck
   * standing at a dock wrote a fresh arrival every time it spoke until the
   * queue caught up. Nobody would have seen a wrong time, because applying
   * them is idempotent, but the driver's history would have filled with the
   * same arrival over and over, and the queue with work to undo it.
   *
   * CI found this and a laptop did not: locally the worker is usually already
   * draining the queue between one call and the next.
   */
  const { data: pending, error: pendingError } = await ctx.db
    .from('driver_facts')
    .select('stop_id, kind')
    .eq('company_id', ctx.companyId)
    .eq('driver_id', ctx.driverId)
    .in('kind', ['arrived', 'departed'])
    .in(
      'stop_id',
      open.map((stop) => stop.id),
    );

  if (pendingError) fail(pendingError, 'The stops could not be read.');

  const told = new Set((pending ?? []).map((fact) => `${fact.stop_id}:${fact.kind}`));

  const since = new Date(Date.now() - WINDOW_HOURS * 3_600_000).toISOString();

  const { data: track, error: trackError } = await ctx.db
    .from('driver_positions')
    .select('at, lat, lng, accuracy_m')
    .eq('company_id', ctx.companyId)
    .eq('driver_id', ctx.driverId)
    .gte('at', since)
    .order('at', { ascending: true })
    .limit(2_000);

  if (trackError) fail(trackError, 'The track could not be read.');

  const seen: Fix[] = track.map((row) => ({
    at: row.at,
    lat: row.lat,
    lng: row.lng,
    accuracyM: row.accuracy_m,
  }));

  if (lastSeen(seen) === null) return [];

  const facts = [];

  for (const stop of open) {
    const place = places.get(stop.facility_id as string);
    if (place === undefined) continue;

    const visit = visitFrom(seen, place);

    const arrivalKnown = stop.arrived_at !== null || told.has(`${stop.id}:arrived`);

    if (!arrivalKnown && visit.arrivedAt !== null) {
      facts.push({
        id: randomUUID(),
        kind: 'arrived' as const,
        loadId: stop.load_id,
        stopId: stop.id,
        happenedAt: visit.arrivedAt,
        payload: { by: 'geofence' },
      });
    }

    // Leaving is only recorded once arriving is on the row, or an out-of-order
    // batch could close a stop that was never opened.
    const arrived = arrivalKnown || visit.arrivedAt !== null;

    if (arrived && visit.departedAt !== null && !told.has(`${stop.id}:departed`)) {
      facts.push({
        id: randomUUID(),
        kind: 'departed' as const,
        loadId: stop.load_id,
        stopId: stop.id,
        happenedAt: visit.departedAt,
        payload: { by: 'geofence' },
      });
    }
  }

  if (facts.length === 0) return [];

  await recordFacts(ctx, facts);
  return facts.map((fact) => fact.id);
}

async function facilityPlaces(
  ctx: Ctx,
  ids: readonly string[],
): Promise<Map<string, { lat: number; lng: number }>> {
  const places = new Map<string, { lat: number; lng: number }>();
  if (ids.length === 0) return places;

  const { data, error } = await ctx.db
    .from('facilities')
    .select('id, lat, lng')
    .eq('company_id', ctx.companyId)
    .in('id', [...new Set(ids)]);

  if (error) fail(error, 'The facilities could not be read.');

  for (const row of data) {
    // A facility nobody has geocoded has no coordinates, and a geofence
    // around null is a geofence around the Gulf of Guinea.
    if (row.lat === null || row.lng === null) continue;
    places.set(row.id, { lat: row.lat, lng: row.lng });
  }

  return places;
}

export type Whereabouts = {
  driverId: string;
  at: string;
  lat: number;
  lng: number;
};

/**
 * The last place each of this carrier's trucks was seen, for the board.
 *
 * One row per driver, newest first — Postgres's distinct on, which supabase-js
 * cannot express, so this takes the recent window and keeps the first of each.
 * The window is what keeps it cheap: the index is (company_id, driver_id, at).
 */
export async function lastSeenByDriver(ctx: Ctx): Promise<Map<string, Whereabouts>> {
  const since = new Date(Date.now() - WINDOW_HOURS * 3_600_000).toISOString();

  const { data, error } = await ctx.db
    .from('driver_positions')
    .select('driver_id, at, lat, lng')
    .eq('company_id', ctx.companyId)
    .gte('at', since)
    .order('at', { ascending: false })
    .limit(2_000);

  if (error) fail(error, 'The last known positions could not be read.');

  const newest = new Map<string, Whereabouts>();
  for (const row of data) {
    if (newest.has(row.driver_id)) continue;
    newest.set(row.driver_id, {
      driverId: row.driver_id,
      at: row.at,
      lat: row.lat,
      lng: row.lng,
    });
  }

  return newest;
}

/**
 * The newest position of each driver asked about, however old.
 *
 * lastSeenByDriver reads a recent window in one query, which suits the board's
 * "seen 4 minutes ago". A map wants every truck it can place, including the
 * one parked since Friday, so this asks once per driver for the newest row —
 * each a single read of the (company_id, driver_id, at) index. A carrier has
 * at most fifty drivers, and the asks run side by side.
 */
export async function newestPositions(
  ctx: Ctx,
  driverIds: readonly string[],
): Promise<Map<string, Whereabouts>> {
  const unique = [...new Set(driverIds)];

  const rows = await Promise.all(
    unique.map(async (driverId) => {
      const { data, error } = await ctx.db
        .from('driver_positions')
        .select('driver_id, at, lat, lng')
        .eq('company_id', ctx.companyId)
        .eq('driver_id', driverId)
        .order('at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) fail(error, 'The last known positions could not be read.');
      return data;
    }),
  );

  const newest = new Map<string, Whereabouts>();
  for (const row of rows) {
    if (row === null) continue;
    newest.set(row.driver_id, { driverId: row.driver_id, at: row.at, lat: row.lat, lng: row.lng });
  }
  return newest;
}
