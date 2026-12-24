import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteOldPositions } from '../../worker/tasks/sweep-positions';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The privacy page says a location is deleted after 30 days. The migration
 * that made the table said so too, and nothing did it.
 */
const admin: Db = adminDb();
const pg = new Client({ connectionString: process.env.DATABASE_URL });
const NOW = new Date();
const daysAgo = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();

let alpha: Carrier;
let bravo: Carrier;

async function left(carrier: Carrier): Promise<number[]> {
  const { data, error } = await admin
    .from('driver_positions')
    .select('at')
    .eq('company_id', carrier.companyId)
    .order('at', { ascending: false });
  expect(error).toBeNull();
  return data!.map((row) => Math.round((NOW.getTime() - Date.parse(row.at)) / 86_400_000));
}

beforeAll(async () => {
  await pg.connect();
  alpha = await createCarrier(admin, 'SweepAlpha');
  bravo = await createCarrier(admin, 'SweepBravo');

  for (const carrier of [alpha, bravo]) {
    await admin.from('driver_positions').delete().eq('company_id', carrier.companyId);
    const { error } = await admin.from('driver_positions').insert(
      [1, 29, 31, 200].map((days) => ({
        company_id: carrier.companyId,
        driver_id: carrier.fleet.driverId,
        at: daysAgo(days),
        lat: 36.1,
        lng: -86.7,
      })),
    );
    if (error) throw new Error(error.message);
  }
}, 120_000);

afterAll(async () => {
  await pg.end();
});

describe('locations older than 30 days', () => {
  it('are deleted for every carrier, and newer ones are kept', async () => {
    const gone = await deleteOldPositions((text, values) => pg.query(text, values), NOW);

    expect(gone).toBeGreaterThanOrEqual(4);
    expect(await left(alpha)).toEqual([1, 29]);
    expect(await left(bravo)).toEqual([1, 29]);
  });
});
