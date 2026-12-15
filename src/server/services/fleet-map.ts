import { seenWords } from '@/domain/geofence';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { listLoads } from './loads';
import { newestPositions } from './positions';

/**
 * Where each truck is, for the map on Dispatch.
 *
 * Nothing here is stored. A truck's place is its driver's phone's last word:
 * the driver on the load it is running, or the owner-operator it belongs to
 * when it is sitting — the same rule the board uses for "seen 4 minutes ago",
 * so the two views never disagree about whose phone speaks for a truck.
 */

/** Past this, a position is old news and the map draws it quieter. */
const FRESH_MINUTES = 120;

export type TruckOnMap = {
  truckId: string;
  unit: string;
  driver: string | null;
  /** Null when no phone has ever said where this truck is. */
  place: { lat: number; lng: number; at: string; seen: string; fresh: boolean } | null;
  /** The load it is running now, if any. */
  load: { id: string; number: string; going: string | null } | null;
};

export async function fleetMap(ctx: Ctx, now: Date = new Date()): Promise<TruckOnMap[]> {
  const [loads, trucks, drivers] = await Promise.all([
    listLoads(ctx),
    ctx.db
      .from('trucks')
      .select('id, unit_number, owner_driver_id')
      .eq('company_id', ctx.companyId)
      .eq('status', 'active')
      .is('archived_at', null)
      .order('unit_number', { ascending: true }),
    ctx.db
      .from('drivers')
      .select('id, name')
      .eq('company_id', ctx.companyId)
      .is('archived_at', null),
  ]);

  if (trucks.error) fail(trucks.error, 'The trucks could not be read.');
  if (drivers.error) fail(drivers.error, 'The drivers could not be read.');

  const driverName = new Map(drivers.data.map((row) => [row.id, row.name] as const));
  const running = loads.filter((load) => load.status === 'dispatched' || load.status === 'in_transit');

  const paired = trucks.data.map((truck) => {
    const load = running.find((row) => row.truckId === truck.id) ?? null;
    const whose = load?.driverId ?? truck.owner_driver_id;
    return { truck, load, whose };
  });

  const places = await newestPositions(
    ctx,
    paired.map((pair) => pair.whose).filter((id): id is string => id !== null),
  );

  return paired.map(({ truck, load, whose }) => {
    const place = whose === null ? undefined : places.get(whose);
    const minutes = place === undefined ? null : (now.getTime() - Date.parse(place.at)) / 60_000;

    return {
      truckId: truck.id,
      unit: truck.unit_number,
      driver: whose === null ? null : driverName.get(whose) ?? null,
      place:
        place === undefined
          ? null
          : {
              lat: place.lat,
              lng: place.lng,
              at: place.at,
              seen: seenWords(place.at, now),
              fresh: minutes !== null && minutes <= FRESH_MINUTES,
            },
      load:
        load === null
          ? null
          : { id: load.id, number: load.loadNumber, going: load.toCity ?? load.to ?? null },
    };
  });
}
