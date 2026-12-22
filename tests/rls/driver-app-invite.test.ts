import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { saveDriver } from '@/server/services/fleet';
import { driversWithoutApp, invite, inviteProblem } from '@/server/services/team';
import {
  adminDb,
  createAccount,
  createCarrier,
  profileId,
  signIn,
  type Carrier,
  type Db,
  type Person,
} from '../support/supabase';

/**
 * A driver typed in during setup can be given the app, and stays one driver.
 *
 * Found by the owner on the live site, 22 December 2026: the setup form for a
 * driver had no email, and inviting that driver later from Settings made a
 * second driver with the login, leaving the first with the history. Now the
 * invitation can name the driver it is for, Settings lists the drivers who
 * still need the app, and the same person cannot be sent two links.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let owner: Ctx;

function ctxOf(person: Person): Ctx {
  return {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: person.role,
    db: person.db,
    companyId: carrier.companyId,
    role: person.role,
    driverId: null,
  };
}

function address(name: string): string {
  return `${name}-${randomBytes(3).toString('hex')}@invite.test`;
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
  carrier = await createCarrier(admin, 'Appinvite');
  owner = ctxOf(carrier.people.owner);
}, 120_000);

describe('giving a typed-in driver the app', () => {
  it('links the login to that driver, and makes no second one', async () => {
    const driverId = await saveDriver(owner, {
      name: 'Amon Rakhmatov',
      phone: null,
      type: 'company',
      status: 'active',
      homeLocation: null,
    });

    expect((await driversWithoutApp(owner)).map((driver) => driver.id)).toContain(driverId);

    const email = address('amon');
    const invitation = await invite(owner, { email, role: 'driver', driverId }, new Date());
    // No Resend key where the tests run: nothing was sent, and it says so.
    expect(invitation.emailed).toBe(false);

    const { data: row } = await admin.from('invitations').select('driver_id').eq('id', invitation.id).single();
    expect(row!.driver_id).toBe(driverId);
    expect((await driversWithoutApp(owner)).map((driver) => driver.id)).not.toContain(driverId);

    const before = await driverCount();

    await createAccount(admin, email, 'Amon Rakhmatov');
    const phone = await signIn(email);
    const token = invitation.link.split('/join/')[1]!;
    const accepted = await phone.rpc('tm_accept_invitation', { p_token: token });
    expect(accepted.error).toBeNull();

    const { data: joined } = await admin
      .from('memberships')
      .select('role, driver_id')
      .eq('company_id', carrier.companyId)
      .eq('user_id', await profileId(phone))
      .single();
    expect(joined).toEqual({ role: 'driver', driver_id: driverId });
    expect(await driverCount()).toBe(before);

    expect(await inviteProblem(owner, email, 'driver')).toBe(`${email} is already on the team.`);
  });

  it('refuses a second link for the same driver, and a second invitation to the same address', async () => {
    const driverId = await saveDriver(owner, {
      name: 'Second Link',
      phone: null,
      type: 'company',
      status: 'active',
      homeLocation: null,
    });
    const email = address('second');
    await invite(owner, { email, role: 'driver', driverId }, new Date());

    await expect(
      invite(owner, { email: address('other'), role: 'driver', driverId }, new Date()),
    ).rejects.toThrow('That driver already has a link waiting.');

    expect(await inviteProblem(owner, email.toUpperCase(), 'driver')).toBe(`${email} has already been invited.`);
  });

  it('is the owner’s to send', async () => {
    const dispatcher = ctxOf(carrier.people.dispatcher);
    expect(await inviteProblem(dispatcher, address('nope'), 'driver')).toBe('Only the owner can invite people.');
  });

  it('leaves out archived drivers', async () => {
    const driverId = await saveDriver(owner, {
      name: 'Gone Driver',
      phone: null,
      type: 'company',
      status: 'active',
      homeLocation: null,
    });
    await admin.from('drivers').update({ archived_at: new Date().toISOString() }).eq('id', driverId);
    expect((await driversWithoutApp(owner)).map((driver) => driver.id)).not.toContain(driverId);
  });
});
