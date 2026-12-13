import { notFound, redirect } from 'next/navigation';
import { MENU_BY_ROLE, type NavKey } from '@/ui/navigation';
import { sectionForPath } from '@/nav';
import { isOfficeRole, type Role } from '@/domain/roles';
import { getContext, getSession, type Ctx } from './context';

export { sectionForPath };

/**
 * Where somebody with no context belongs.
 *
 * A null ctx means one of two very different things, and treating them the
 * same is a redirect loop: either nobody is signed in, or somebody is signed
 * in and has no carrier yet. Sending the second kind to /login bounces them
 * straight back, because the proxy sees their session and forwards them to
 * /today, which has no context either.
 *
 * That is exactly what happened to the first person to confirm an account on
 * the live site: they clicked the link in their email and the browser gave up
 * after twenty redirects. They had done nothing wrong — they simply had no
 * carrier yet, which is the normal state of somebody who has just signed up.
 */
export async function wherever(): Promise<'/login' | '/onboarding'> {
  return (await getSession()) === null ? '/login' : '/onboarding';
}

/**
 * Who may open which section.
 *
 * The menu itself lives in src/ui/navigation.ts (the design kit owns it, so the
 * sidebar and this guard can never disagree). A hidden section is not reachable
 * by typing its URL either: it answers 404 rather than "not allowed", which
 * would tell someone what exists.
 */
function canSee(role: Role, key: NavKey): boolean {
  if (!isOfficeRole(role)) return false;
  return MENU_BY_ROLE[role as Exclude<Role, 'driver'>].includes(key);
}

export async function requireSection(key: NavKey): Promise<Ctx> {
  const ctx = await getContext();
  if (!ctx) redirect(await wherever());
  if (!isOfficeRole(ctx.role)) redirect('/d');
  if (!canSee(ctx.role, key)) notFound();
  return ctx;
}

export async function requireRole(key: NavKey, roles: readonly Role[]): Promise<Ctx> {
  const ctx = await requireSection(key);
  if (!roles.includes(ctx.role)) notFound();
  return ctx;
}
