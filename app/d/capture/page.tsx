import { redirect } from 'next/navigation';
import { isOfficeRole } from '@/domain/roles';
import { getContext } from '@/server/context';
import { asDriver, myLoads } from '@/server/services/driver';
import { CaptureScreen } from './capture-screen';

export const metadata = { title: 'Paperwork' };

/** D3, Capture (docs/spec/screens.md). */
export default async function CapturePage() {
  const ctx = await getContext();
  if (ctx === null) redirect('/login');
  if (isOfficeRole(ctx.role)) redirect('/today');
  if (ctx.driverId === null) redirect('/login');

  const loads = await myLoads(asDriver(ctx));

  return <CaptureScreen initial={loads} companyId={ctx.companyId} />;
}
