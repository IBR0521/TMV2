import { cache } from 'react';
import * as Sentry from '@sentry/nextjs';
import { type Role, isRole, isOfficeRole } from '@/domain/roles';
import { createDbClient, type Db } from './db/client';
import { NoCompanyError, NotSignedInError } from './errors';

/**
 * session -> { userId, companyId, role }
 *
 * Nothing downstream ever takes a company_id from input: services read it from
 * the context, and the database checks it again through RLS. See CLAUDE.md,
 * rule 1.
 */
export type Session = {
  /** public.users.id, not the auth id. */
  userId: string;
  authId: string;
  email: string;
  name: string;
  db: Db;
};

export { NoCompanyError, NotSignedInError };

export type Ctx = Session & {
  companyId: string;
  role: Role;
  /** Set for drivers once phase 2 links a login to a driver row. */
  driverId: string | null;
};

/**
 * Who is signed in, without needing a company. Null when nobody is.
 *
 * Memoised for the length of one request, which is worth more here than it
 * looks: a page and the shell around it both ask, and the guard asks again.
 *
 * The token is verified here rather than at the Auth server — the project
 * signs with ES256, so getClaims checks the signature locally against a cached
 * public key. What is left is the one row lookup, which is also what keeps
 * removal immediate: no users row, no session, token or no token.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const db = await createDbClient();

  const { data: verified } = await db.auth.getClaims();
  const authId = verified?.claims.sub;
  if (authId === undefined) return null;

  const { data: profile } = await db
    .from('users')
    .select('id, email, name')
    .eq('auth_id', authId)
    .maybeSingle();

  if (!profile) return null;

  return {
    userId: profile.id,
    authId,
    email: profile.email,
    name: profile.name,
    db,
  };
});

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) throw new NotSignedInError();
  return session;
}

/**
 * The full context. One company per account in v2; if an account is a member of
 * several, the office role wins and then the oldest membership. Company
 * switching is a later phase.
 */
export const getContext = cache(async (): Promise<Ctx | null> => {
  const session = await getSession();
  if (!session) return null;

  const { data: memberships } = await session.db
    .from('memberships')
    .select('company_id, role, driver_id, created_at')
    .eq('user_id', session.userId)
    .eq('status', 'active')
    .order('created_at', { ascending: true });

  if (!memberships || memberships.length === 0) return null;

  const chosen =
    memberships.find((m) => isRole(m.role) && isOfficeRole(m.role)) ?? memberships[0];
  if (!chosen || !isRole(chosen.role)) return null;

  Sentry.setTag('company_id', chosen.company_id);

  return {
    ...session,
    companyId: chosen.company_id,
    role: chosen.role,
    driverId: chosen.driver_id,
  };
});

export async function requireContext(): Promise<Ctx> {
  // getContext calls getSession itself, so asking for both told us apart a
  // stranger from a member with no carrier — at the cost of doing the whole
  // lookup twice. The memo makes the second one free, and the order here
  // keeps the two errors distinct.
  const ctx = await getContext();
  if (ctx) return ctx;

  throw (await getSession()) === null ? new NotSignedInError() : new NoCompanyError();
}
