import { wallClockOf } from '../../src/domain/time';
import { serviceDb } from '../db';

/**
 * Who to tell, and what to tell them.
 *
 * Both notification rules want the same three things — which driver is on
 * this load, what the load is called, and the stop that matters — so they
 * share one fetcher and one shape.
 */
export type DriverAlert = {
  driverId: string | null;
  loadId: string | null;
  loadNumber: string | null;
  loadStatus: string | null;
  /** The stop in question, as a driver would read it. */
  stop: { name: string | null; apptStart: string | null; apptEnd?: string | null; seq: number } | null;
};

const nothing: DriverAlert = {
  driverId: null,
  loadId: null,
  loadNumber: null,
  loadStatus: null,
  stop: null,
};

async function loadAndStop(
  companyId: string,
  loadId: string,
  stopId: string | null,
): Promise<DriverAlert> {
  const db = serviceDb();

  const { data: load, error } = await db
    .from('loads')
    .select('id, load_number, status, driver_id')
    .eq('company_id', companyId)
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw new Error(`loads: ${error.message}`);
  if (load === null) return nothing;

  // The stop named, or the first one on the load: a driver just given a load
  // wants to know where they are going first.
  const query = db
    .from('load_stops')
    .select('id, seq, facility_id, appt_start, appt_end, timezone')
    .eq('company_id', companyId)
    .eq('load_id', loadId);

  const { data: stops, error: stopsError } = await (stopId === null
    ? query.order('seq', { ascending: true }).limit(1)
    : query.eq('id', stopId).limit(1));

  if (stopsError) throw new Error(`load_stops: ${stopsError.message}`);

  const stop = stops?.[0] ?? null;

  let name: string | null = null;
  if (stop?.facility_id != null) {
    const { data: facility } = await db
      .from('facilities')
      .select('name')
      .eq('company_id', companyId)
      .eq('id', stop.facility_id)
      .maybeSingle();
    name = facility?.name ?? null;
  }

  return {
    driverId: load.driver_id,
    loadId: load.id,
    loadNumber: load.load_number,
    loadStatus: load.status,
    stop:
      stop === null
        ? null
        : {
            name,
            // The time at the dock, which is the only time a driver cares
            // about (src/domain/time.ts).
            apptStart:
              stop.appt_start === null ? null : wallClockOf(stop.appt_start, stop.timezone),
            // The deadline, at the dock: a driver has to know the latest too.
            apptEnd: stop.appt_end === null ? null : wallClockOf(stop.appt_end, stop.timezone),
            seq: stop.seq,
          },
  };
}

/** For load.dispatched, where the subject is the load. */
export async function alertForLoad(
  companyId: string,
  loadId: string,
): Promise<{ alert: DriverAlert }> {
  return { alert: await loadAndStop(companyId, loadId, null) };
}

/** For stop.rescheduled, where the subject is the stop. */
export async function alertForStop(
  companyId: string,
  stopId: string,
): Promise<{ alert: DriverAlert }> {
  const { data: stop, error } = await serviceDb()
    .from('load_stops')
    .select('load_id')
    .eq('company_id', companyId)
    .eq('id', stopId)
    .maybeSingle();

  if (error) throw new Error(`load_stops: ${error.message}`);
  if (stop === null) return { alert: nothing };

  return { alert: await loadAndStop(companyId, stop.load_id, stopId) };
}
