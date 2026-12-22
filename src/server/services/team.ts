import { randomBytes } from 'node:crypto';
import { appUrl } from '@/env';
import { INVITATION_DAYS, invitationExpiresAt, invitationLetter } from '@/domain/invitations';
import { canInviteRole, type Role } from '@/domain/roles';
import type { Ctx, Session } from '../context';
import { fail } from '../db/errors';
import { emailSender } from '../email';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * The team: who is in this company, and who has been invited.
 *
 * An invitation is a link. It is emailed to the person through Resend and
 * also shown to the office to copy, because a dispatcher reaches a driver by
 * text as often as by email. Nothing here will ever send an SMS (CLAUDE.md,
 * rule 5).
 */
export type TeamMember = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  status: 'active' | 'invited' | 'disabled';
  joinedAt: string;
};

export type Invitation = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  link: string;
};

function inviteLink(token: string): string {
  return `${appUrl()}/join/${token}`;
}

export async function listTeam(ctx: Ctx): Promise<TeamMember[]> {
  const { data, error } = await ctx.db
    .from('memberships')
    .select('id, user_id, role, status, created_at, users!inner(name, email)')
    .eq('company_id', ctx.companyId)
    .order('created_at', { ascending: true });

  if (error) fail(error, 'The team could not be read.');

  return data.map((row) => ({
    membershipId: row.id,
    userId: row.user_id,
    name: row.users.name,
    email: row.users.email,
    role: row.role,
    status: row.status,
    joinedAt: row.created_at,
  }));
}

export async function listInvitations(ctx: Ctx): Promise<Invitation[]> {
  const { data, error } = await ctx.db
    .from('invitations')
    .select('id, email, role, token, expires_at')
    .eq('company_id', ctx.companyId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (error) fail(error, 'The invitations could not be read.');

  return data.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: row.expires_at,
    link: inviteLink(row.token),
  }));
}

/** An invitation just made, and whether its email actually left. */
export type Invited = Invitation & { emailed: boolean };

/**
 * Why this email cannot be invited, before anything is written.
 *
 * Asked first by the driver form, which makes a driver and then invites them:
 * a refusal after the driver exists would leave the office with a driver they
 * think failed to save, and a second one when they press Add again.
 */
export async function inviteProblem(ctx: Ctx, rawEmail: string, role: Role): Promise<string | null> {
  if (!canInviteRole(ctx.role, role)) return 'Only the owner can invite people.';

  const email = rawEmail.trim().toLowerCase();

  const [alreadyHere, alreadyAsked] = await Promise.all([
    ctx.db
      .from('memberships')
      .select('id, users!inner(email)')
      .eq('company_id', ctx.companyId)
      .eq('users.email', email)
      .limit(1)
      .maybeSingle(),
    ctx.db
      .from('invitations')
      .select('id')
      .eq('company_id', ctx.companyId)
      .eq('email', email)
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle(),
  ]);

  if (alreadyHere.data) return `${email} is already on the team.`;
  if (alreadyAsked.data) return `${email} has already been invited.`;
  return null;
}

/**
 * Why this driver cannot be sent a link: they have the app already, or one is
 * already out. One driver row, one login (20261129000300).
 */
async function driverProblem(ctx: Ctx, driverId: string): Promise<string | null> {
  const [signedIn, linkOut] = await Promise.all([
    ctx.db
      .from('memberships')
      .select('id')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle(),
    ctx.db
      .from('invitations')
      .select('id')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle(),
  ]);

  if (signedIn.data) return 'That driver already has the app.';
  if (linkOut.data) return 'That driver already has a link waiting. Copy it from their page in Fleet.';
  return null;
}

export async function invite(
  ctx: Ctx,
  input: { email: string; role: Role; driverId?: string | null },
  now: Date,
): Promise<Invited> {
  const email = input.email.trim().toLowerCase();

  const problem = await inviteProblem(ctx, email, input.role);
  if (problem !== null) throw new ActionError(problem);

  const driverId = input.role === 'driver' ? (input.driverId ?? null) : null;
  if (driverId !== null) {
    const taken = await driverProblem(ctx, driverId);
    if (taken !== null) throw new ActionError(taken);
  }

  // 43 url-safe characters: the whole link is the secret.
  const token = randomBytes(32).toString('base64url');
  const expiresAt = invitationExpiresAt(now, INVITATION_DAYS);

  const { data, error } = await ctx.db
    .from('invitations')
    .insert({
      company_id: ctx.companyId,
      email,
      role: input.role,
      // Which driver row this login becomes, for an invitation sent from the
      // Fleet screen. Accepting it is what links the two (phase 4a).
      driver_id: driverId,
      token,
      expires_at: expiresAt.toISOString(),
      invited_by: ctx.userId,
    })
    .select('id, email, role, token, expires_at')
    .single();

  if (error) fail(error, `${email} has already been invited.`);

  await audit.record(ctx, {
    action: 'invitation.created',
    subjectType: 'invitation',
    subjectId: data.id,
    after: { email, role: input.role, driver_id: driverId },
  });

  const link = inviteLink(data.token);
  const emailed = await emailInvitation(ctx, {
    email,
    role: data.role,
    link,
    expiresAt: new Date(data.expires_at),
  });

  return {
    id: data.id,
    email: data.email,
    role: data.role,
    expiresAt: data.expires_at,
    link,
    emailed,
  };
}

/**
 * Send the link by email. A failure here does not undo the invitation: the
 * link is on screen to copy either way, and the office is told which it was.
 */
async function emailInvitation(
  ctx: Ctx,
  input: { email: string; role: Role; link: string; expiresAt: Date },
): Promise<boolean> {
  if (input.role === 'owner') return false;

  const { data: company } = await ctx.db
    .from('companies')
    .select('name')
    .eq('id', ctx.companyId)
    .maybeSingle();

  const letter = invitationLetter({
    company: company?.name ?? 'Your carrier',
    role: input.role,
    email: input.email,
    link: input.link,
    expiresAt: input.expiresAt,
  });

  const sent = await emailSender().send({ to: input.email, ...letter, attachments: [] });
  // The stand-in answers "ok" without sending, so it does not count as emailed.
  return sent.ok && sent.by !== 'stand-in';
}

/**
 * Drivers who could still be sent a link: not archived, no login, no link
 * already out. Settings offers these when someone is invited as a driver, so
 * the login joins the driver the office already typed in instead of making a
 * second one with the same name.
 */
export type DriverChoice = { id: string; name: string };

export async function driversWithoutApp(ctx: Ctx): Promise<DriverChoice[]> {
  const [drivers, logins, links] = await Promise.all([
    ctx.db
      .from('drivers')
      .select('id, name')
      .eq('company_id', ctx.companyId)
      .is('archived_at', null)
      .order('name', { ascending: true }),
    ctx.db
      .from('memberships')
      .select('driver_id')
      .eq('company_id', ctx.companyId)
      .eq('status', 'active')
      .not('driver_id', 'is', null),
    ctx.db
      .from('invitations')
      .select('driver_id')
      .eq('company_id', ctx.companyId)
      .eq('status', 'pending')
      .not('driver_id', 'is', null),
  ]);

  if (drivers.error) fail(drivers.error, 'The drivers could not be read.');
  if (logins.error) fail(logins.error, 'The drivers could not be read.');
  if (links.error) fail(links.error, 'The drivers could not be read.');

  const taken = new Set<string>([
    ...logins.data.map((row) => row.driver_id as string),
    ...links.data.map((row) => row.driver_id as string),
  ]);

  return drivers.data
    .filter((driver) => !taken.has(driver.id))
    .map((driver) => ({ id: driver.id, name: driver.name }));
}

export async function revokeInvitation(ctx: Ctx, invitationId: string): Promise<void> {
  if (!canInviteRole(ctx.role, 'dispatcher')) {
    throw new ActionError('Only the owner can withdraw an invitation.');
  }

  const { data, error } = await ctx.db
    .from('invitations')
    .update({ status: 'revoked' })
    .eq('company_id', ctx.companyId)
    .eq('id', invitationId)
    .eq('status', 'pending')
    .select('id, email')
    .maybeSingle();

  if (error) fail(error, 'That invitation could not be withdrawn.');
  if (!data) throw new ActionError('That invitation is no longer open.');

  await audit.record(ctx, {
    action: 'invitation.revoked',
    subjectType: 'invitation',
    subjectId: data.id,
    before: { email: data.email, status: 'pending' },
    after: { status: 'revoked' },
  });
}

/**
 * Accepting an invitation. Like signup, the account is not a member yet, so
 * this goes through a database function; it checks the token, the expiry and
 * that the invitation was addressed to this account's email.
 */
export async function acceptInvitation(session: Session, token: string): Promise<string> {
  const { data, error } = await session.db.rpc('tm_accept_invitation', { p_token: token });

  if (error) fail(error, 'This invitation has expired or was already used.');
  return data as string;
}

// ---------------------------------------------------------------------------
// Who can sign in as a driver
// ---------------------------------------------------------------------------
/**
 * Whether this driver has the app, and if not, whether a link is out.
 *
 * A driver row and a login are two different things: the office keeps records
 * about a person long before that person has a phone in the app, and a driver
 * who leaves keeps their record and loses their login. This says which state
 * one driver is in, for the panel on their page.
 */
export type DriverAccess = {
  signedIn: { name: string; email: string } | null;
  invitation: Invitation | null;
};

export async function driverAccess(ctx: Ctx, driverId: string): Promise<DriverAccess> {
  const [membership, invitation] = await Promise.all([
    ctx.db
      .from('memberships')
      .select('users!inner(name, email)')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .eq('status', 'active')
      .maybeSingle(),
    ctx.db
      .from('invitations')
      .select('id, email, role, token, expires_at')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', driverId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (membership.error) fail(membership.error, 'That driver could not be read.');
  if (invitation.error) fail(invitation.error, 'That driver could not be read.');

  const person = membership.data?.users ?? null;

  return {
    signedIn: person === null ? null : { name: person.name, email: person.email },
    invitation:
      invitation.data === null
        ? null
        : {
            id: invitation.data.id,
            email: invitation.data.email,
            role: invitation.data.role,
            expiresAt: invitation.data.expires_at,
            link: inviteLink(invitation.data.token),
          },
  };
}
