import { redirect } from 'next/navigation';
import { getContext } from '@/server/context';
import { isOfficeRole } from '@/domain/roles';
import { asDriver, myLoads } from '@/server/services/driver';
import { LoadsScreen } from './loads-screen';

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
  if (ctx === null) redirect('/login');

  // The office has its own app. An owner who is also set up as a driver lands
  // here only by asking for it, and gets sent back.
  if (isOfficeRole(ctx.role)) redirect('/today');
  if (ctx.driverId === null) redirect('/login');

  const loads = await myLoads(asDriver(ctx));

  return (
    <LoadsScreen initial={loads} now={new Date().toISOString()} companyId={ctx.companyId} />
  );
}
