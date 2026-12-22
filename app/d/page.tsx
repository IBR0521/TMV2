import { redirect } from 'next/navigation';
import { getContext } from '@/server/context';
import { isOfficeRole } from '@/domain/roles';
import { asDriver, myLoads } from '@/server/services/driver';
import { LoadsScreen } from './loads-screen';
import { NotLinked } from './not-linked';

export const metadata = { title: 'My loads' };

/**
 * The driver app (docs/spec/screens.md, D1 and D2).
 *
 * Rendered on the server for the first paint, then the phone takes over from
 * its own copy: the screen must work when this page came out of a cache and
 * the office is unreachable. See src/driver/use-driver.ts.
 */
export default async function DriverPage() {
  const ctx = await getContext();
  // Back here after signing in: the app is not the website (src/nav.ts).
  if (ctx === null) redirect('/login?next=%2Fd');

  // The office has its own app. An owner who is also set up as a driver lands
  // here only by asking for it, and gets sent back.
  if (isOfficeRole(ctx.role)) redirect('/today');
  // A driver login linked to no driver: say so, rather than loop through sign-in.
  if (ctx.driverId === null) return <NotLinked ctx={ctx} />;

  const loads = await myLoads(asDriver(ctx), { forPhone: true });

  return (
    <LoadsScreen initial={loads} now={new Date().toISOString()} companyId={ctx.companyId} />
  );
}
