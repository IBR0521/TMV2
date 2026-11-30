import type { Point } from '../../src/domain/distance';
import { serviceDb } from '../db';
import { router, type Route } from '../routing';

/**
 * How far a load actually goes, for a load nobody has typed miles onto.
 *
 * The stops have to be geocoded for this to answer at all (phase 2 puts
 * facilities on the map with the Census geocoder), and the answer is only
 * ever offered — the rule turns it into a card and somebody accepts it.
 */
export type LoadDistance = {
  loadId: string | null;
  loadNumber: string | null;
  /** Miles already on the load, if any. */
  milesOnLoad: number | null;
  route: Route | null;
  /** Stops with no coordinates, which is why there is no answer. */
  unplaced: string[];
};

export async function loadDistanceFor(
  companyId: string,
  loadId: string,
): Promise<{ distance: LoadDistance }> {
  const db = serviceDb();

  const { data: load, error } = await db
    .from('loads')
    .select('id, load_number, total_miles')
    .eq('company_id', companyId)
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw new Error(`loads: ${error.message}`);
  if (load === null) {
    return { distance: { loadId: null, loadNumber: null, milesOnLoad: null, route: null, unplaced: [] } };
  }

  const { data: stops, error: stopError } = await db
    .from('load_stops')
    .select('seq, facilities(name, lat, lng)')
    .eq('company_id', companyId)
    .eq('load_id', loadId)
    .order('seq', { ascending: true });

  if (stopError) throw new Error(`load_stops: ${stopError.message}`);

  const points: Point[] = [];
  const unplaced: string[] = [];

  for (const stop of stops ?? []) {
    const facility = stop.facilities;

    if (facility?.lat == null || facility.lng == null) {
      unplaced.push(facility?.name ?? `stop ${stop.seq}`);
      continue;
    }

    points.push({ lat: facility.lat, lng: facility.lng });
  }

  return {
    distance: {
      loadId: load.id,
      loadNumber: load.load_number,
      milesOnLoad: load.total_miles,
      route: unplaced.length > 0 ? null : await router().route(points),
      unplaced,
    },
  };
}
