import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * "Drivers get a narrower policy" (CLAUDE.md, rule 1).
 *
 * auth_company_ids() returns office memberships only, so the uniform tenant
 * policy never covers a driver. That is what makes a table added in a later
 * phase invisible to drivers until someone writes a driver policy for it on
 * purpose. A driver's whole world is its own company row, its own profile and
 * membership, and — from phase 2 — its own driver row and its own expiring
 * paperwork. Nothing else in the fleet, and nothing of a colleague's.
 */
const admin: Db = adminDb();

let carrier: Carrier;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Narrow');
}, 120_000);

describe('a driver', () => {
  it('reads the company it works for', async () => {
    const { data, error } = await carrier.people.driver.db.from('companies').select('id, name');

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data?.[0]?.id).toBe(carrier.companyId);
  });

  it('reads its own membership and no colleague’s', async () => {
    const { data, error } = await carrier.people.driver.db
      .from('memberships')
      .select('role, user_id');

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data?.[0]?.role).toBe('driver');
    expect(data?.[0]?.user_id).toBe(carrier.people.driver.userId);
  });

  for (const table of [
    'suggestions',
    'events',
    'audit_log',
    'invitations',
    'number_sequences',
    'files',
    'ai_usage',
    'automation_settings',
    'automation_test_pings',
    'subscriptions',
    // Phase 2's fleet and customers: a driver has no business in any of them.
    'trucks',
    'trailers',
    'customers',
    'customer_contacts',
    'facilities',
    'import_mappings',
  ] as const) {
    it(`sees nothing in ${table}`, async () => {
      const { data, error } = await carrier.people.driver.db.from(table).select('id');
      expect(error ? [] : (data ?? [])).toEqual([]);
    });
  }

  it('reads its own driver row and no colleague’s', async () => {
    const { data, error } = await carrier.people.driver.db.from('drivers').select('id, name');

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data?.[0]?.id).toBe(carrier.fleet.driverId);
  });

  it('reads its own paperwork and no colleague’s', async () => {
    const { data, error } = await carrier.people.driver.db
      .from('compliance_documents')
      .select('kind, driver_id');

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data?.[0]?.kind).toBe('cdl');
    expect(data?.[0]?.driver_id).toBe(carrier.fleet.driverId);
  });

  it('cannot change its own paperwork', async () => {
    const before = await admin
      .from('compliance_documents')
      .select('expires_on')
      .eq('driver_id', carrier.fleet.driverId)
      .single();

    await carrier.people.driver.db
      .from('compliance_documents')
      .update({ expires_on: '2030-01-01' })
      .eq('driver_id', carrier.fleet.driverId);

    const after = await admin
      .from('compliance_documents')
      .select('expires_on')
      .eq('driver_id', carrier.fleet.driverId)
      .single();

    expect(after.data?.expires_on).toBe(before.data?.expires_on);
  });

  it('cannot put anything into the automation pipe', async () => {
    const before = await admin
      .from('automation_test_pings')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', carrier.companyId);

    await carrier.people.driver.db
      .from('automation_test_pings')
      .insert({ company_id: carrier.companyId, note: 'from a driver' });

    const after = await admin
      .from('automation_test_pings')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', carrier.companyId);

    expect(after.count).toBe(before.count);
  });

  it('cannot invite anyone', async () => {
    const result = await carrier.people.driver.db.from('invitations').insert({
      company_id: carrier.companyId,
      email: 'stranger@elsewhere.test',
      role: 'dispatcher',
      token: 'x'.repeat(43),
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });

    expect(result.error).not.toBeNull();
  });
});

describe('the office', () => {
  it('lets a dispatcher put something into the automation pipe', async () => {
    const result = await carrier.people.dispatcher.db
      .from('automation_test_pings')
      .insert({ company_id: carrier.companyId, note: 'from a dispatcher' })
      .select('id')
      .single();

    expect(result.error).toBeNull();
    expect(result.data?.id).toBeTruthy();
  });

  it('cannot edit its own plan', async () => {
    const before = await admin
      .from('subscriptions')
      .select('truck_limit')
      .eq('company_id', carrier.companyId)
      .single();

    await carrier.people.owner.db
      .from('subscriptions')
      .update({ truck_limit: 500 })
      .eq('company_id', carrier.companyId);

    const after = await admin
      .from('subscriptions')
      .select('truck_limit')
      .eq('company_id', carrier.companyId)
      .single();

    expect(after.data?.truck_limit).toBe(before.data?.truck_limit);
  });
});

/**
 * Phase 4a. The driver app's whole write surface is this one table, and these
 * are the rules that make the design in docs/spec/architecture.md true rather
 * than merely intended: a driver records facts about their own load, and
 * nobody — driver or office — can change one afterwards.
 */
describe('driver facts', () => {
  let mine: string;
  let theirs: string;
  let truckId: string;

  beforeAll(async () => {
    const truck = await admin
      .from('trucks')
      .select('id')
      .eq('company_id', carrier.companyId)
      .limit(1)
      .single();
    truckId = truck.data!.id;

    const loads = await admin
      .from('loads')
      .insert([
        {
          company_id: carrier.companyId,
          load_number: 'DRIVER-1',
          status: 'dispatched',
          driver_id: carrier.fleet.driverId,
          truck_id: truckId,
        },
        {
          company_id: carrier.companyId,
          load_number: 'DRIVER-2',
          status: 'dispatched',
          driver_id: carrier.fleet.colleagueDriverId,
          truck_id: truckId,
        },
      ])
      .select('id, load_number');

    if (loads.error) throw new Error(`driver loads: ${loads.error.message}`);

    mine = loads.data.find((row) => row.load_number === 'DRIVER-1')!.id;
    theirs = loads.data.find((row) => row.load_number === 'DRIVER-2')!.id;
  }, 60_000);

  const fact = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    company_id: carrier.companyId,
    driver_id: carrier.fleet.driverId,
    load_id: mine,
    kind: 'arrived' as const,
    happened_at: '2026-11-29T09:00:00Z',
    ...over,
  });

  it('records one on its own load', async () => {
    const result = await carrier.people.driver.db
      .from('driver_facts')
      .insert(fact())
      .select('id')
      .single();

    expect(result.error).toBeNull();
    expect(result.data?.id).toBeTruthy();
  });

  it('cannot record one on a colleague’s load', async () => {
    const result = await carrier.people.driver.db
      .from('driver_facts')
      .insert(fact({ load_id: theirs }));

    expect(result.error).not.toBeNull();
  });

  it('cannot record one as a colleague', async () => {
    const result = await carrier.people.driver.db
      .from('driver_facts')
      .insert(fact({ driver_id: carrier.fleet.colleagueDriverId }));

    expect(result.error).not.toBeNull();
  });

  // The phone makes the id, so a replayed outbox lands on this: refused by the
  // primary key rather than stored twice.
  it('cannot send the same fact twice', async () => {
    const twice = fact();

    const first = await carrier.people.driver.db.from('driver_facts').insert(twice);
    const second = await carrier.people.driver.db.from('driver_facts').insert(twice);

    expect(first.error).toBeNull();
    expect(second.error).not.toBeNull();

    const { count } = await admin
      .from('driver_facts')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', carrier.companyId)
      .eq('id', twice.id);

    expect(count).toBe(1);
  });

  it('cannot change one once it is in', async () => {
    const row = fact({ happened_at: '2026-11-29T10:00:00Z' });
    await carrier.people.driver.db.from('driver_facts').insert(row);

    await carrier.people.driver.db
      .from('driver_facts')
      .update({ happened_at: '2026-11-29T23:00:00Z' })
      .eq('id', row.id);

    const after = await admin
      .from('driver_facts')
      .select('happened_at')
      .eq('id', row.id)
      .single();

    expect(after.data?.happened_at).toBe('2026-11-29T10:00:00+00:00');
  });

  it('cannot delete one', async () => {
    const row = fact();
    await carrier.people.driver.db.from('driver_facts').insert(row);
    await carrier.people.driver.db.from('driver_facts').delete().eq('id', row.id);

    const { count } = await admin
      .from('driver_facts')
      .select('id', { count: 'exact', head: true })
      .eq('id', row.id);

    expect(count).toBe(1);
  });

  it('reads its own and no colleague’s', async () => {
    const theirFact = {
      id: randomUUID(),
      company_id: carrier.companyId,
      driver_id: carrier.fleet.colleagueDriverId,
      load_id: theirs,
      kind: 'arrived' as const,
      happened_at: '2026-11-29T09:00:00Z',
    };
    await admin.from('driver_facts').insert(theirFact);

    const { data, error } = await carrier.people.driver.db
      .from('driver_facts')
      .select('id, driver_id');

    expect(error).toBeNull();
    expect(data?.length).toBeGreaterThan(0);
    expect(data?.every((row) => row.driver_id === carrier.fleet.driverId)).toBe(true);
  });

  // The office reads what the driver recorded. It cannot write one, and it
  // cannot tidy one up either: a dispatcher who could edit an arrival time
  // would make the detention figures an opinion.
  it('is readable by the office and writable by nobody there', async () => {
    const read = await carrier.people.dispatcher.db
      .from('driver_facts')
      .select('id, kind, happened_at');

    expect(read.error).toBeNull();
    expect(read.data?.length).toBeGreaterThan(0);

    const written = await carrier.people.dispatcher.db.from('driver_facts').insert(fact());
    expect(written.error).not.toBeNull();
  });
});

/**
 * Phase 4c. The second and last thing a driver may write, and the narrowest:
 * a device of their own to be notified on, which they can take off again, and
 * nothing they can read — not even their own list.
 */
describe('a device to be alerted on', () => {
  const device = (over: Record<string, unknown> = {}) => ({
    company_id: carrier.companyId,
    driver_id: carrier.fleet.driverId,
    endpoint: `https://push.example.test/${randomUUID()}`,
    p256dh: 'a-key',
    auth: 'a-secret',
    ...over,
  });

  it('is registered by the driver who carries it', async () => {
    const result = await carrier.people.driver.db.from('push_subscriptions').insert(device());

    expect(result.error).toBeNull();
  });

  it('cannot be registered for a colleague', async () => {
    const result = await carrier.people.driver.db
      .from('push_subscriptions')
      .insert(device({ driver_id: carrier.fleet.colleagueDriverId }));

    expect(result.error).not.toBeNull();
  });

  it('can be taken off again', async () => {
    const mine = device();
    await carrier.people.driver.db.from('push_subscriptions').insert(mine);
    const removed = await carrier.people.driver.db
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', mine.endpoint);
    expect(removed.error).toBeNull();

    const { count } = await admin
      .from('push_subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('endpoint', mine.endpoint);

    expect(count).toBe(0);
  });

  it('cannot be taken off a colleague', async () => {
    const theirs = device({ driver_id: carrier.fleet.colleagueDriverId });
    await admin.from('push_subscriptions').insert(theirs);

    await carrier.people.driver.db
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', theirs.endpoint);

    const { count } = await admin
      .from('push_subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('endpoint', theirs.endpoint);

    expect(count).toBe(1);
  });

  // A driver sees the devices in their own pocket. The office sees none of
  // it: which phones somebody carries is not a carrier record.
  it('is read by its own driver and by nobody in the office', async () => {
    const asDriver = await carrier.people.driver.db
      .from('push_subscriptions')
      .select('driver_id');
    const asOwner = await carrier.people.owner.db.from('push_subscriptions').select('driver_id');

    expect(asDriver.error).toBeNull();
    expect(asDriver.data?.length).toBeGreaterThan(0);
    expect(asDriver.data?.every((row) => row.driver_id === carrier.fleet.driverId)).toBe(true);

    expect(asOwner.data ?? []).toEqual([]);
  });
});

/**
 * The owner who also drives.
 *
 * At five to ten trucks the owner is often in one of the trucks. Before
 * 20261213000200 they could not be: one person held one role per carrier, and
 * auth_driver_ids() only answered for a membership whose role was literally
 * 'driver'.
 *
 * What made it worth fixing rather than documenting is how it failed. The app
 * decides who is a driver from membership.driver_id, so such a person got into
 * the driver app; reads came back through the office policy, so the screens
 * were full; and then every tap was refused, because driver_facts has exactly
 * one insert policy and it asks auth_driver_ids(). A screen that looks like it
 * works and records nothing is worse than a locked door.
 */
describe('an owner who also drives', () => {
  let ownerDriverId: string;
  let loadId: string;

  beforeAll(async () => {
    // The owner takes a truck: their membership gets a driver row, and the
    // role stays what it was.
    const driver = await admin
      .from('drivers')
      .insert({ company_id: carrier.companyId, name: 'The owner, driving', status: 'active' })
      .select('id')
      .single();
    if (driver.error) throw new Error(`owner driver row: ${driver.error.message}`);
    ownerDriverId = driver.data.id;

    const linked = await admin
      .from('memberships')
      .update({ driver_id: ownerDriverId })
      .eq('company_id', carrier.companyId)
      .eq('user_id', carrier.people.owner.userId);
    if (linked.error) throw new Error(`link the owner: ${linked.error.message}`);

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
        load_number: 'OWNER-DRIVES-1',
        status: 'dispatched',
        driver_id: ownerDriverId,
        truck_id: truck.data!.id,
      })
      .select('id')
      .single();
    if (load.error) throw new Error(`owner load: ${load.error.message}`);
    loadId = load.data.id;
  }, 60_000);

  it('is a driver as far as the database is concerned', async () => {
    const { data, error } = await carrier.people.owner.db.rpc('auth_driver_ids');

    expect(error).toBeNull();
    expect(data).toEqual([ownerDriverId]);
  });

  /** The one that used to fail silently. */
  it('can record that it arrived', async () => {
    const { error } = await carrier.people.owner.db.from('driver_facts').insert({
      company_id: carrier.companyId,
      id: randomUUID(),
      driver_id: ownerDriverId,
      load_id: loadId,
      kind: 'arrived',
      happened_at: new Date().toISOString(),
    });

    expect(error, 'an owner who drives could not record a fact').toBeNull();
  });

  it('can register the phone it wants alerting on', async () => {
    const { error } = await carrier.people.owner.db.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: ownerDriverId,
      endpoint: `https://push.test/${randomUUID()}`,
      p256dh: 'key',
      auth: 'auth',
    });

    expect(error, 'an owner who drives could not be alerted').toBeNull();
  });

  /** And is still the owner: the office did not narrow when the truck opened. */
  it('keeps the whole office', async () => {
    const { data, error } = await carrier.people.owner.db.rpc('auth_company_ids');

    expect(error).toBeNull();
    expect(data).toEqual([carrier.companyId]);
  });

  it('does not make a plain driver into an owner', async () => {
    const { data } = await carrier.people.driver.db.rpc('auth_company_ids');

    expect(data).toEqual([]);
  });
});
