import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { fleetMap } from '@/server/services/fleet-map';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The map on Dispatch: each truck where its driver's phone last put it.
 *
 * Against real rows and the office's own session, so RLS decides what the map
 * may read — and a second carrier's phones must never show up on it.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let other: Carrier;
let ctx: Ctx;
let runningTruck: string;
let ownerTruck: string;
let quietTruck: string;

const NOW = new Date();
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

async function truck(company: string, unit: string, owner: string | null = null): Promise<string> {
  const { data, error } = await admin
    .from('trucks')
    .insert({ company_id: company, unit_number: unit, owner_driver_id: owner })
    .select('id')
    .single();
  if (error) throw new Error(`truck ${unit}: ${error.message}`);
  return data.id;
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Map');
  other = await createCarrier(admin, 'Elsewhere');

  const person = carrier.people.dispatcher;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'dispatcher',
    db: person.db,
    companyId: carrier.companyId,
    role: 'dispatcher',
    driverId: null,
  };

  const { driverId, colleagueDriverId } = carrier.fleet;

  // A truck on a load: its place is the load's driver's phone.
  runningTruck = await truck(carrier.companyId, 'M-1');
  const load = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: 'MAP-1',
      status: 'in_transit',
      driver_id: driverId,
      truck_id: runningTruck,
    })
    .select('id')
    .single();
  if (load.error) throw new Error(`load: ${load.error.message}`);

  // A parked owner-operator: its place is the owner's phone.
  ownerTruck = await truck(carrier.companyId, 'M-2', colleagueDriverId);

  // A truck nobody's phone speaks for.
  quietTruck = await truck(carrier.companyId, 'M-3');

  const positions = await admin.from('driver_positions').insert([
    { company_id: carrier.companyId, driver_id: driverId, at: ago(30), lat: 33.0, lng: -97.0 },
    { company_id: carrier.companyId, driver_id: driverId, at: ago(4), lat: 33.1, lng: -97.1 },
    { company_id: carrier.companyId, driver_id: colleagueDriverId, at: ago(60 * 26), lat: 35.1, lng: -90.0 },
    { company_id: other.companyId, driver_id: other.fleet.driverId, at: ago(1), lat: 40.0, lng: -75.0 },
  ]);
  if (positions.error) throw new Error(`positions: ${positions.error.message}`);
}, 120_000);

describe('the fleet map', () => {
  it("puts a truck on a load where its driver's phone last was, with the load", async () => {
    const trucks = await fleetMap(ctx, NOW);
    const running = trucks.find((row) => row.truckId === runningTruck);

    expect(running?.place).toMatchObject({ lat: 33.1, lng: -97.1, fresh: true, seen: '4 minutes ago' });
    expect(running?.load?.number).toBe('MAP-1');
  });

  it("puts a parked owner-operator's truck where the owner's phone was, marked old", async () => {
    const trucks = await fleetMap(ctx, NOW);
    const parked = trucks.find((row) => row.truckId === ownerTruck);

    expect(parked?.place).toMatchObject({ lat: 35.1, fresh: false, seen: 'yesterday' });
    expect(parked?.load).toBeNull();
  });

  it('lists a truck no phone has placed, without a place', async () => {
    const trucks = await fleetMap(ctx, NOW);
    expect(trucks.find((row) => row.truckId === quietTruck)?.place).toBeNull();
  });

  it("never shows another carrier's phones", async () => {
    const trucks = await fleetMap(ctx, NOW);
    expect(trucks.some((row) => row.place?.lat === 40.0)).toBe(false);
  });
});
