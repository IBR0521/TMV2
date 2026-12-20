import { beforeAll, describe, expect, it } from 'vitest';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * tm_order_stops renumbers a load's stops. It runs as the caller, so RLS
 * decides whose stops it can touch: another carrier's load looks like a load
 * whose stops "have changed", and nothing is written.
 */
const admin: Db = adminDb();

let alpha: Carrier;
let beta: Carrier;
let loadId: string;
let stops: string[];

async function seqs(): Promise<Record<string, number>> {
  const { data, error } = await admin.from('load_stops').select('id, seq').eq('load_id', loadId);
  if (error) throw new Error(error.message);
  return Object.fromEntries(data.map((row) => [row.id, row.seq]));
}

beforeAll(async () => {
  alpha = await createCarrier(admin, 'orderalpha');
  beta = await createCarrier(admin, 'orderbeta');

  const load = await admin
    .from('loads')
    .insert({ company_id: alpha.companyId, load_number: '9001', status: 'draft' })
    .select('id')
    .single();
  if (load.error) throw new Error(load.error.message);
  loadId = load.data.id;

  const rows = await admin
    .from('load_stops')
    .insert(
      ['delivery', 'delivery', 'pickup'].map((type, index) => ({
        company_id: alpha.companyId,
        load_id: loadId,
        seq: index + 1,
        type: type as 'pickup' | 'delivery',
        timezone: 'America/Chicago',
      })),
    )
    .select('id, seq')
    .order('seq', { ascending: true });
  if (rows.error) throw new Error(rows.error.message);
  stops = rows.data.map((row) => row.id);
});

describe('tm_order_stops', () => {
  it('puts the carrier’s own stops in the order given', async () => {
    const [d1, d2, p] = stops as [string, string, string];
    const { error } = await alpha.people.dispatcher.db.rpc('tm_order_stops', {
      p_load_id: loadId,
      p_stop_ids: [p, d1, d2],
    });
    expect(error).toBeNull();
    expect(await seqs()).toEqual({ [p]: 1, [d1]: 2, [d2]: 3 });
  });

  it('refuses a list that leaves a stop out or names one twice', async () => {
    const [d1, d2] = stops as [string, string, string];
    for (const wrong of [[d1, d2], [d1, d1, d2]]) {
      const { error } = await alpha.people.dispatcher.db.rpc('tm_order_stops', {
        p_load_id: loadId,
        p_stop_ids: wrong,
      });
      expect(error?.message).toMatch(/have changed/);
    }
  });

  it('cannot touch another carrier’s load', async () => {
    const before = await seqs();
    const { error } = await beta.people.owner.db.rpc('tm_order_stops', {
      p_load_id: loadId,
      p_stop_ids: [...stops].reverse(),
    });
    expect(error?.message).toMatch(/have changed/);
    expect(await seqs()).toEqual(before);
  });

  it('cannot be used by the carrier’s own driver', async () => {
    const before = await seqs();
    await alpha.people.driver.db.rpc('tm_order_stops', {
      p_load_id: loadId,
      p_stop_ids: [...stops].reverse(),
    });
    expect(await seqs()).toEqual(before);
  });
});
