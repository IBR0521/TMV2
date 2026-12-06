import { redirect } from 'next/navigation';
import { getContext } from '@/server/context';
import { isOfficeRole } from '@/domain/roles';
import { asDriver } from '@/server/services/driver';
import { myPay } from '@/server/services/driver-pay';
import { PayScreen } from './pay-screen';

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
  if (ctx === null) redirect('/login');
  if (isOfficeRole(ctx.role)) redirect('/pay');
  if (ctx.driverId === null) redirect('/login');

  const settlements = await myPay(asDriver(ctx));

  return <PayScreen settlements={settlements} />;
}
