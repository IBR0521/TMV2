import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { ActionError } from '@/server/errors';
import { archiveDriver, archiveTruck } from '@/server/services/fleet';
import { listArchived, restore } from '@/server/services/archive';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Migration 20261220000200: an archived driver cannot sign in, a restored one
 * can, and the owner can delete a record nothing points at — nobody else, and
 * nothing with history.
 */
const admin: Db = adminDb();

let alpha: Carrier;
let beta: Carrier;

async function membershipStatus(carrier: Carrier): Promise<string> {
  const { data, error } = await admin
    .from('memberships')
    .select('status')
    .eq('company_id', carrier.companyId)
    .eq('driver_id', carrier.fleet.driverId)
    .single();
  if (error) throw new Error(error.message);
  return data.status;
}

async function aTruck(carrier: Carrier, unit: string): Promise<string> {
  const { data, error } = await admin
    .from('trucks')
    .insert({ company_id: carrier.companyId, unit_number: unit })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

async function exists(table: 'trucks' | 'customers', id: string): Promise<boolean> {
  const { data, error } = await admin.from(table).select('id').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}

function officeCtx(carrier: Carrier): Ctx {
  const person = carrier.people.dispatcher;
  return {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'dispatcher',
    db: person.db,
    companyId: carrier.companyId,
    role: 'dispatcher',
    driverId: null,
  };
}

beforeAll(async () => {
  alpha = await createCarrier(admin, 'archivealpha');
  beta = await createCarrier(admin, 'archivebeta');
}, 120_000);

describe('archiving through the services', () => {
  it('refuses a driver on a load still going, naming the load', async () => {
    const ctx = officeCtx(beta);
    const truckId = await aTruck(beta, 'ARC0');
    const load = await admin.from('loads').insert({
      company_id: beta.companyId,
      load_number: '9201',
      status: 'dispatched',
      driver_id: beta.fleet.driverId,
      truck_id: truckId,
    });
    expect(load.error).toBeNull();

    await expect(archiveDriver(ctx, beta.fleet.driverId)).rejects.toThrow(ActionError);
    await expect(archiveDriver(ctx, beta.fleet.driverId)).rejects.toThrow(/#9201/);

    // Once the load is delivered, the driver can go, history and all.
    await admin.from('loads').update({ status: 'delivered' }).eq('company_id', beta.companyId).eq('load_number', '9201');
    await archiveDriver(ctx, beta.fleet.driverId);
    expect(await membershipStatus(beta)).toBe('disabled');

    await restore(ctx, 'driver', beta.fleet.driverId);
    expect(await membershipStatus(beta)).toBe('active');
  });

  it('lists what was archived, and restores it', async () => {
    const ctx = officeCtx(beta);
    const truckId = await aTruck(beta, 'ARC1');
    await archiveTruck(ctx, truckId);

    const listed = await listArchived(ctx, 'truck');
    expect(listed.map((row) => row.name)).toContain('Unit ARC1');

    await restore(ctx, 'truck', truckId);
    expect((await listArchived(ctx, 'truck')).map((row) => row.id)).not.toContain(truckId);
    await expect(restore(ctx, 'truck', truckId)).rejects.toThrow(/not in the archive/);
  });
});

describe('a driver’s sign-in follows the driver', () => {
  it('ends when the driver is archived and comes back when restored', async () => {
    const office = alpha.people.dispatcher.db;
    const driver = alpha.people.driver.db;
    expect(await membershipStatus(alpha)).toBe('active');

    const archived = await office
      .from('drivers')
      .update({ archived_at: new Date().toISOString(), status: 'inactive' })
      .eq('id', alpha.fleet.driverId);
    expect(archived.error).toBeNull();
    expect(await membershipStatus(alpha)).toBe('disabled');

    // Disabled counts for nothing: the driver sees none of the carrier.
    const seen = await driver.from('loads').select('id');
    expect(seen.data ?? []).toEqual([]);

    const restored = await office
      .from('drivers')
      .update({ archived_at: null, status: 'active' })
      .eq('id', alpha.fleet.driverId);
    expect(restored.error).toBeNull();
    expect(await membershipStatus(alpha)).toBe('active');
  });
});

describe('tm_delete_unused', () => {
  it('lets the owner delete a truck nothing points at, and records it', async () => {
    const truckId = await aTruck(alpha, 'DEL1');
    const { error } = await alpha.people.owner.db.rpc('tm_delete_unused', { p_kind: 'truck', p_id: truckId });
    expect(error).toBeNull();
    expect(await exists('trucks', truckId)).toBe(false);

    const audit = await admin
      .from('audit_log')
      .select('action')
      .eq('company_id', alpha.companyId)
      .eq('subject_id', truckId);
    expect(audit.data?.map((row) => row.action)).toEqual(['truck.deleted']);
  });

  it('refuses anything with history on it', async () => {
    const truckId = await aTruck(alpha, 'DEL2');
    const load = await admin
      .from('loads')
      .insert({ company_id: alpha.companyId, load_number: '9101', status: 'draft', truck_id: truckId });
    expect(load.error).toBeNull();

    const { error } = await alpha.people.owner.db.rpc('tm_delete_unused', { p_kind: 'truck', p_id: truckId });
    expect(error?.code).toBe('P0001');
    expect(await exists('trucks', truckId)).toBe(true);

    // The fixture driver has a sign-in pointing at them: that is history too.
    const driver = await alpha.people.owner.db.rpc('tm_delete_unused', {
      p_kind: 'driver',
      p_id: alpha.fleet.driverId,
    });
    expect(driver.error?.code).toBe('P0001');
  });

  it('is for the owner only', async () => {
    const truckId = await aTruck(alpha, 'DEL3');
    for (const role of ['dispatcher', 'accounting', 'driver'] as const) {
      const { error } = await alpha.people[role].db.rpc('tm_delete_unused', { p_kind: 'truck', p_id: truckId });
      expect(error?.code).toBe('42501');
    }
    expect(await exists('trucks', truckId)).toBe(true);
  });

  it('cannot reach another carrier’s records', async () => {
    const customer = await admin
      .from('customers')
      .insert({ company_id: alpha.companyId, name: 'Never billed' })
      .select('id')
      .single();
    if (customer.error) throw new Error(customer.error.message);

    const { error } = await beta.people.owner.db.rpc('tm_delete_unused', {
      p_kind: 'customer',
      p_id: customer.data.id,
    });
    expect(error?.code).toBe('42501');
    expect(await exists('customers', customer.data.id)).toBe(true);
  });

  it('knows only four kinds of thing', async () => {
    const { error } = await alpha.people.owner.db.rpc('tm_delete_unused', {
      p_kind: 'loads',
      p_id: alpha.fleet.driverId,
    });
    expect(error?.code).toBe('22023');
  });
});
