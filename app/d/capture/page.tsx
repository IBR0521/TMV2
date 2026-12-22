import { redirect } from 'next/navigation';
import { isOfficeRole } from '@/domain/roles';
import { getContext } from '@/server/context';
import { asDriver, myLoads } from '@/server/services/driver';
import { CaptureScreen } from './capture-screen';
import { NotLinked } from '../not-linked';

export const metadata = { title: 'Paperwork' };

/** D3, Capture (docs/spec/screens.md). */
export default async function CapturePage() {
  const ctx = await getContext();
  // Back here after signing in: the app is not the website (src/nav.ts).
  if (ctx === null) redirect('/login?next=%2Fd%2Fcapture');
  if (isOfficeRole(ctx.role)) redirect('/today');
  // A driver login linked to no driver: say so, rather than loop through sign-in.
  if (ctx.driverId === null) return <NotLinked ctx={ctx} />;

  const loads = await myLoads(asDriver(ctx), { forPhone: true });

  return <CaptureScreen initial={loads} companyId={ctx.companyId} />;
}
