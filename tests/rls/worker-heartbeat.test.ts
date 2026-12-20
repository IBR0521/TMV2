import { beforeAll, describe, expect, it } from 'vitest';
import { adminDb, anonDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * worker_heartbeat is the one row the worker stamps every minute. It is not a
 * tenant table: everybody signed in may read it, because the banner is the
 * same for every carrier, and nobody but the worker may write it, because a
 * browser that could stamp it could hide that the worker is down.
 */
const admin: Db = adminDb();
let alpha: Carrier;

beforeAll(async () => {
  alpha = await createCarrier(admin, 'heartbeatalpha');
  const { error } = await admin
    .from('worker_heartbeat')
    .upsert({ id: true, seen_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
});

describe('the worker heartbeat', () => {
  it('can be read by anybody signed in', async () => {
    const { data, error } = await alpha.people.owner.db.from('worker_heartbeat').select('seen_at');
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it('cannot be read before signing in', async () => {
    const { data } = await anonDb().from('worker_heartbeat').select('seen_at');
    expect(data ?? []).toHaveLength(0);
  });

  it('cannot be written from a browser', async () => {
    const old = '2020-01-01T00:00:00Z';
    await alpha.people.owner.db.from('worker_heartbeat').update({ seen_at: old }).eq('id', true);
    await alpha.people.owner.db.from('worker_heartbeat').upsert({ id: true, seen_at: old });
    await alpha.people.owner.db.from('worker_heartbeat').delete().eq('id', true);

    const { data } = await admin.from('worker_heartbeat').select('seen_at').single();
    expect(data?.seen_at.startsWith('2020')).toBe(false);
  });

  it('holds one row at most', async () => {
    const { error } = await admin
      .from('worker_heartbeat')
      .insert({ id: false, seen_at: new Date().toISOString() });
    expect(error).not.toBeNull();
  });
});
