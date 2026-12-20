import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  createAccount,
  createCarrier,
  profileId,
  signIn,
  type Carrier,
  type Db,
} from '../support/supabase';

/**
 * A driver login always has a driver behind it.
 *
 * Found on the live site on 15 December 2026: someone invited as a driver from
 * Settings, which names no driver row, got a login linked to nothing, and the
 * driver app sent them round in a loop. Accepting such an invitation now makes
 * the driver row and links it.
 */
const admin: Db = adminDb();

let carrier: Carrier;

async function invite(email: string, driverId: string | null = null): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const { error } = await carrier.people.owner.db.from('invitations').insert({
    company_id: carrier.companyId,
    email,
    role: 'driver',
    token,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    driver_id: driverId,
  });
  if (error) throw new Error(`invite: ${error.message}`);
  return token;
}

async function newPerson(name: string): Promise<{ email: string; db: Db; userId: string }> {
  const email = `${name.toLowerCase().replace(/\W+/g, '-')}-${randomBytes(3).toString('hex')}@invite.test`;
  await createAccount(admin, email, name);
  const db = await signIn(email);
  return { email, db, userId: await profileId(db) };
}

async function membership(userId: string) {
  const { data, error } = await admin
    .from('memberships')
    .select('role, driver_id')
    .eq('company_id', carrier.companyId)
    .eq('user_id', userId)
    .single();
  if (error) throw new Error(`membership: ${error.message}`);
  return data;
}

async function driverCount(): Promise<number> {
  const { count, error } = await admin
    .from('drivers')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', carrier.companyId);
  if (error) throw new Error(`drivers: ${error.message}`);
  return count ?? 0;
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Invites');
}, 120_000);

describe('accepting a driver invitation', () => {
  it('makes a driver named after the person when the invitation names none', async () => {
    const person = await newPerson('Ibrohim Raxmatov');
    const token = await invite(person.email);

    const accepted = await person.db.rpc('tm_accept_invitation', { p_token: token });
    expect(accepted.error).toBeNull();

    const joined = await membership(person.userId);
    expect(joined.role).toBe('driver');
    expect(joined.driver_id).not.toBeNull();

    const driver = await admin.from('drivers').select('name').eq('id', joined.driver_id!).single();
    expect(driver.data?.name).toBe('Ibrohim Raxmatov');

    // The invitation remembers which driver it became, as one sent from Fleet does.
    const sent = await admin.from('invitations').select('driver_id').eq('token', token).single();
    expect(sent.data?.driver_id).toBe(joined.driver_id);

    // And the driver can read their own row, which is what the app keys off.
    const mine = await person.db.from('drivers').select('id').eq('id', joined.driver_id!);
    expect(mine.data).toHaveLength(1);
  });

  it('links the named driver and makes no other when Fleet sent it', async () => {
    const row = await admin
      .from('drivers')
      .insert({ company_id: carrier.companyId, name: 'Named In Fleet' })
      .select('id')
      .single();
    const person = await newPerson('Someone Else');
    const token = await invite(person.email, row.data!.id);
    const before = await driverCount();

    await person.db.rpc('tm_accept_invitation', { p_token: token });

    expect((await membership(person.userId)).driver_id).toBe(row.data!.id);
    expect(await driverCount()).toBe(before);
  });

  it('keeps the driver an account is already linked to when invited again', async () => {
    const person = await newPerson('Returning Driver');
    await person.db.rpc('tm_accept_invitation', { p_token: await invite(person.email) });
    const first = (await membership(person.userId)).driver_id;
    const before = await driverCount();

    await person.db.rpc('tm_accept_invitation', { p_token: await invite(person.email) });

    expect((await membership(person.userId)).driver_id).toBe(first);
    expect(await driverCount()).toBe(before);
  });
});
