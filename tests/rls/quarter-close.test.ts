import { beforeAll, describe, expect, it } from 'vitest';
import { somethingToFile } from '../../worker/tasks/close-the-quarter';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The quarter-close card: only for a quarter the carrier has something in.
 *
 * Filming the how-to videos found a carrier that started trading in October
 * asked for its Q3 return in December: the miles were counted over every
 * quarter. And the quarter ran to the 31st, which September does not have,
 * so fuel bought in Q3 was never counted at all.
 */
const admin: Db = adminDb();
let carrier: Carrier;
let truckId: string;

const Q3 = { year: 2026, quarter: 3 };
const Q4 = { year: 2026, quarter: 4 };

beforeAll(async () => {
  carrier = await createCarrier(admin, 'QuarterClose');
  // The fixture carrier comes with a tank of its own; these tests place their own.
  await admin.from('fuel_purchases').delete().eq('company_id', carrier.companyId);
  const { data: truck } = await admin
    .from('trucks')
    .insert({ company_id: carrier.companyId, unit_number: '301' })
    .select('id')
    .single();
  truckId = truck!.id;
}, 120_000);

describe('whether a quarter has anything to file from', () => {
  it('says nothing about a quarter with no fuel and no miles in it', async () => {
    expect(await somethingToFile(admin, carrier.companyId, Q3)).toBe(false);
  });

  it('does not count the miles of a later quarter', async () => {
    const { data: load, error } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `QC-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        driver_id: carrier.fleet.driverId,
        truck_id: truckId,
        delivered_at: '2026-10-14T18:00:00Z',
        total_miles: 640,
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    await admin.from('load_state_miles').insert([
      { company_id: carrier.companyId, load_id: load!.id, state: 'TN', miles: 400 },
      { company_id: carrier.companyId, load_id: load!.id, state: 'GA', miles: 240 },
    ]);

    expect(await somethingToFile(admin, carrier.companyId, Q3)).toBe(false);
    expect(await somethingToFile(admin, carrier.companyId, Q4)).toBe(true);
  });

  it('counts fuel bought on the last day of September', async () => {
    const { error } = await admin.from('fuel_purchases').insert({
      company_id: carrier.companyId,
      bought_on: '2026-09-30',
      state: 'TN',
      gallons: 118.4,
      amount_cents: 41_200,
      source: 'manual',
    });
    expect(error).toBeNull();

    expect(await somethingToFile(admin, carrier.companyId, Q3)).toBe(true);
  });
});
