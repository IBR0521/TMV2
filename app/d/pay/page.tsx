import { redirect } from 'next/navigation';
import { getContext } from '@/server/context';
import { isOfficeRole } from '@/domain/roles';
import { asDriver } from '@/server/services/driver';
import { myPay } from '@/server/services/driver-pay';
import { PayScreen } from './pay-screen';
import { NotLinked } from '../not-linked';

export const metadata = { title: 'My pay' };

/**
 * D4, My pay.
 *
 * Read on the server every time, unlike loads: a driver does not need last
 * month's pay at a dock with no signal, and a phone that gets handed in
 * should not be carrying it. RLS decides what comes back — their own approved
 * settlements, and nobody else's.
 */
export default async function PayPage() {
  const ctx = await getContext();
  // Back here after signing in: the app is not the website (src/nav.ts).
  if (ctx === null) redirect('/login?next=%2Fd%2Fpay');
  if (isOfficeRole(ctx.role)) redirect('/pay');
  // A driver login linked to no driver: say so, rather than loop through sign-in.
  if (ctx.driverId === null) return <NotLinked ctx={ctx} />;

  const settlements = await myPay(asDriver(ctx));

  return <PayScreen settlements={settlements} />;
}
