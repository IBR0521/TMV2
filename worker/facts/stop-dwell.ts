import { dwellAt, type Dwell } from '../../src/domain/detention';
import { serviceDb } from '../db';

/**
 * How long the truck sat at a stop, and where.
 *
 * The trigger hands the rule the stop row, which knows when it arrived and
 * left but not how much free time that dock allows — that is on the facility.
 * This fetches the missing half so the rule can stay a pure function.
 */
export type StopDwell = {
  dwell: Dwell | null;
  loadId: string | null;
  loadNumber: string | null;
  facilityName: string | null;
  freeMinutes: number;
  /** Where the load had got to when the departure arrived. */
  loadStatus: string | null;
  /** True when this is the earliest pickup on the load: the trip starting. */
  isFirstPickup: boolean;
};

export async function stopDwellFor(companyId: string, stopId: string): Promise<StopDwell> {
  const db = serviceDb();

  const { data: stop, error } = await db
    .from('load_stops')
    .select('load_id, facility_id, arrived_at, departed_at, seq, type')
    .eq('company_id', companyId)
    .eq('id', stopId)
    .maybeSingle();

  if (error) throw new Error(`stop: ${error.message}`);
  if (stop === null) {
    return {
      dwell: null,
      loadId: null,
      loadNumber: null,
      facilityName: null,
      freeMinutes: 0,
      loadStatus: null,
      isFirstPickup: false,
    };
  }

  const [facility, load] = await Promise.all([
    stop.facility_id === null
      ? Promise.resolve({ data: null, error: null })
      : db
          .from('facilities')
          .select('name, detention_free_minutes')
          .eq('company_id', companyId)
          .eq('id', stop.facility_id)
          .maybeSingle(),
    db
      .from('loads')
      .select('load_number, status')
      .eq('company_id', companyId)
      .eq('id', stop.load_id)
      .maybeSingle(),
  ]);

  if (facility.error) throw new Error(`facility: ${facility.error.message}`);
  if (load.error) throw new Error(`load: ${load.error.message}`);

  // The trip starts when the truck leaves the first place it loads at. A load
  // with two pickups is not in transit after the second one — it already was.
  const { data: pickups, error: pickupsError } = await db
    .from('load_stops')
    .select('seq')
    .eq('company_id', companyId)
    .eq('load_id', stop.load_id)
    .eq('type', 'pickup')
    .order('seq', { ascending: true })
    .limit(1);

  if (pickupsError) throw new Error(`pickups: ${pickupsError.message}`);

  const firstPickupSeq = pickups?.[0]?.seq ?? null;

  // A stop with no facility has no free time on record. Charging from the
  // first minute would be a guess about somebody else's dock, so it is
  // treated as generous rather than mean: two hours, the usual.
  const freeMinutes = facility.data?.detention_free_minutes ?? 120;

  return {
    dwell: dwellAt({
      arrivedAt: stop.arrived_at,
      departedAt: stop.departed_at,
      freeMinutes,
    }),
    loadId: stop.load_id,
    loadNumber: load.data?.load_number ?? null,
    facilityName: facility.data?.name ?? null,
    freeMinutes,
    loadStatus: load.data?.status ?? null,
    isFirstPickup: stop.type === 'pickup' && firstPickupSeq !== null && stop.seq === firstPickupSeq,
  };
}
