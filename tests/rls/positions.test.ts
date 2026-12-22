import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { asDriver } from '@/server/services/driver';
import { lastSeenByDriver, record } from '@/server/services/positions';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A truck arriving at a dock without anybody saying so.
 *
 * The maths has its own tests in tests/domain/geofence.test.ts, against tracks
 * made up in the file. This is the other half: that a real track, posted by a
 * real session, through RLS, against a real facility, closes a real stop — and
 * that the fact it writes is the same one a driver's thumb writes, because
 * everything downstream believes the fact and not the phone.
 */
const admin: Db = adminDb();

/** Costco Buford, from one of the manifests this was built against. */
const DOCK = { lat: 34.0787, lng: -83.9908 };

function north(metres: number) {
  return { lat: DOCK.lat + metres / 111_320, lng: DOCK.lng };
}

/** A run of fixes, every two minutes, ending now. */
function approach(places: readonly { lat: number; lng: number }[]) {
  const end = Date.now() - 60_000;
  return places.map((place, index) => ({
    at: new Date(end - (places.length - 1 - index) * 2 * 60_000).toISOString(),
    lat: place.lat,
    lng: place.lng,
    accuracyM: 12,
  }));
}

let carrier: Carrier;
let ctx: Ctx;
let loadId: string;
let stopId: string;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Whereabouts');

  const person = carrier.people.driver;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'driver',
    db: person.db,
    companyId: carrier.companyId,
    role: 'driver',
    driverId: carrier.fleet.driverId,
  };

  const facility = await admin
    .from('facilities')
    .insert({
      company_id: carrier.companyId,
      name: 'Costco Buford',
      address: '1550 Mall Of Georgia Blvd, Buford, GA 30519',
      lat: DOCK.lat,
      lng: DOCK.lng,
    })
    .select('id')
    .single();
  if (facility.error) throw new Error(`facility: ${facility.error.message}`);

  const truck = await admin
    .from('trucks')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();

  const load = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: 'WHERE-1',
      status: 'dispatched',
      driver_id: carrier.fleet.driverId,
      truck_id: truck.data!.id,
    })
    .select('id')
    .single();
  if (load.error) throw new Error(`load: ${load.error.message}`);
  loadId = load.data.id;

  const stop = await admin
    .from('load_stops')
    .insert({
      company_id: carrier.companyId,
      load_id: loadId,
      seq: 1,
      type: 'delivery',
      facility_id: facility.data.id,
      timezone: 'America/New_York',
    })
    .select('id')
    .single();
  if (stop.error) throw new Error(`stop: ${stop.error.message}`);
  stopId = stop.data.id;
}, 120_000);

async function factsOnTheStop(): Promise<{ kind: string; happened_at: string }[]> {
  const { data, error } = await admin
    .from('driver_facts')
    .select('kind, happened_at')
    .eq('company_id', carrier.companyId)
    .eq('stop_id', stopId)
    .order('happened_at', { ascending: true });

  if (error) throw new Error(`facts: ${error.message}`);
  return data;
}

describe('a phone reporting where it is', () => {
  it('records nothing from an empty batch', async () => {
    expect(await record(asDriver(ctx), [])).toEqual({ kept: 0, noticed: [], onLoad: true });
  });

  it('keeps what it is sent, and nothing twice', async () => {
    const fixes = approach([north(40_000), north(30_000)]);

    const first = await record(asDriver(ctx), fixes);
    expect(first.kept).toBe(2);

    // The same batch again, which is what a phone on a bad connection does.
    const again = await record(asDriver(ctx), fixes);
    expect(again.kept).toBe(0);
  });

  it('notices nothing from a truck that is still miles away', async () => {
    expect(await factsOnTheStop()).toEqual([]);
  });
});

describe('arriving without anybody saying so', () => {
  it('closes the stop when the truck stands at the dock', async () => {
    // Coming in, then standing still for ten minutes.
    const fixes = approach([
      north(9_000),
      north(3_000),
      north(60),
      north(45),
      north(55),
      north(50),
      north(48),
    ]);

    const { noticed } = await record(asDriver(ctx), fixes);

    expect(noticed, 'the geofence noticed nothing').toHaveLength(1);

    const facts = await factsOnTheStop();
    expect(facts.map((fact) => fact.kind)).toEqual(['arrived']);
  });

  /**
   * The fact is the whole point. Everything after this — detention, the load
   * moving to in transit, the board — reads driver_facts and has no idea
   * whether a thumb or a geofence put the row there.
   */
  it('writes the same fact a thumb would have written', async () => {
    const { data, error } = await admin
      .from('driver_facts')
      .select('driver_id, load_id, stop_id, kind, payload')
      .eq('company_id', carrier.companyId)
      .eq('stop_id', stopId)
      .eq('kind', 'arrived')
      .single();

    expect(error).toBeNull();
    expect(data?.driver_id).toBe(carrier.fleet.driverId);
    expect(data?.load_id).toBe(loadId);
    // The one difference, and it is a note rather than a behaviour: the row
    // says what noticed it, for anybody later asking why the time is what it
    // is.
    expect(data?.payload).toMatchObject({ by: 'geofence' });
  });

  it('does not record arriving twice when the phone keeps talking', async () => {
    // The fact from the test above is written and still waiting for the
    // worker, which is the state this has to survive: a parked truck repeats
    // its position every ninety seconds, and arrived_at does not reach the
    // stop row until the queue is drained. CI caught this because its worker
    // is idle; a laptop with one running hid it.
    const { data: stop } = await admin
      .from('load_stops')
      .select('arrived_at')
      .eq('id', stopId)
      .single();
    expect(stop?.arrived_at, 'the stop row has not caught up yet').toBeNull();

    await record(asDriver(ctx), approach([north(52), north(47), north(50)]));

    const arrivals = (await factsOnTheStop()).filter((fact) => fact.kind === 'arrived');
    expect(arrivals).toHaveLength(1);
  });

  it('knows which truck it was, for the board', async () => {
    const seen = await lastSeenByDriver(ctx);
    const place = seen.get(carrier.fleet.driverId);

    expect(place).toBeDefined();
    expect(place?.lat).toBeCloseTo(DOCK.lat, 2);
  });
});

describe('what a carrier that does not want this gets', () => {
  it('records the positions and decides nothing', async () => {
    await admin
      .from('companies')
      .update({ auto_arrive: false })
      .eq('id', carrier.companyId);

    const other = await admin
      .from('facilities')
      .insert({
        company_id: carrier.companyId,
        name: 'Second Dock',
        address: '2 Second Street, Buford, GA 30519',
        lat: DOCK.lat + 0.5,
        lng: DOCK.lng,
      })
      .select('id')
      .single();

    const stop = await admin
      .from('load_stops')
      .insert({
        company_id: carrier.companyId,
        load_id: loadId,
        seq: 2,
        type: 'delivery',
        facility_id: other.data!.id,
        timezone: 'America/New_York',
      })
      .select('id')
      .single();

    const at = { lat: DOCK.lat + 0.5, lng: DOCK.lng };
    const { kept, noticed } = await record(
      asDriver(ctx),
      approach([at, at, at, at, at]),
    );

    expect(kept, 'the positions were not kept').toBeGreaterThan(0);
    expect(noticed, 'it decided something it was told not to').toEqual([]);

    const { data } = await admin
      .from('driver_facts')
      .select('id')
      .eq('stop_id', stop.data!.id);

    expect(data).toEqual([]);

    await admin.from('companies').update({ auto_arrive: true }).eq('id', carrier.companyId);
  });
});

describe('what one carrier cannot do to another', () => {
  it('cannot record a position for somebody else’s driver', async () => {
    const stranger = await createCarrier(admin, 'Elsewhere');

    const { error } = await carrier.people.driver.db.from('driver_positions').insert({
      company_id: stranger.companyId,
      driver_id: stranger.fleet.driverId,
      at: new Date().toISOString(),
      lat: DOCK.lat,
      lng: DOCK.lng,
    });

    expect(error, 'a driver wrote a position into another carrier').not.toBeNull();
  });

  it('cannot read where a colleague has been', async () => {
    const { data, error } = await carrier.people.driver.db
      .from('driver_positions')
      .select('driver_id')
      .neq('driver_id', carrier.fleet.driverId);

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

// Last, and in its own carrier: making one takes seconds, and the arrival
// tests above lean on readings timed a minute ago.
describe('a driver between loads', () => {
  it('tells the phone when there is no load on the go, so it stops tracking', async () => {
    const idle = await createCarrier(admin, 'Idle');
    const person = idle.people.driver;

    const recorded = await record(
      asDriver({
        userId: person.userId,
        authId: '',
        email: person.email,
        name: 'driver',
        db: person.db,
        companyId: idle.companyId,
        role: 'driver',
        driverId: idle.fleet.driverId,
      }),
      [],
    );

    expect(recorded.onLoad).toBe(false);
  });
});
