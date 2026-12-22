import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { addCheckCall } from '@/server/services/loads';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A check call is typed in the carrier's own clock. Found in review
 * (22 December 2026): it was read in the server's clock, so on the live site
 * (UTC) a call typed as 9:06 in Chicago was saved as 9:06 UTC, six hours off.
 * This runs wherever the tests run, in whatever zone, and must not care.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let loadId: string;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Checkcall'); // America/Chicago
  const person = carrier.people.owner;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: carrier.companyId,
    role: 'owner',
    driverId: null,
  };

  const { data: load } = await admin
    .from('loads')
    .select('id')
    .eq('company_id', carrier.companyId)
    .limit(1)
    .single();
  loadId = load!.id;
});

describe('a check call', () => {
  it('is read in the carrier clock, whatever the server clock is', async () => {
    const id = await addCheckCall(ctx, loadId, '2026-12-22T09:06', 'I-40 near Little Rock', null);

    const { data } = await admin.from('check_calls').select('at').eq('id', id).single();
    // 9:06 in Chicago in winter is 15:06 UTC.
    expect(new Date(data!.at).toISOString()).toBe('2026-12-22T15:06:00.000Z');
  });

  it('refuses something that is not a time', async () => {
    await expect(addCheckCall(ctx, loadId, 'yesterday-ish', 'Somewhere', null)).rejects.toThrow(
      'Enter when the call was.',
    );
  });
});
