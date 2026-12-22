import { redirect } from 'next/navigation';
import { isOfficeRole } from '@/domain/roles';
import { getContext } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { asDriver, myLoads, myPaperwork } from '@/server/services/driver';
import { MeScreen } from './me-screen';
import { NotLinked } from '../not-linked';

export const metadata = { title: 'Me' };

/** D5, Me (docs/spec/screens.md). */
export default async function MePage() {
  const ctx = await getContext();
  // Back here after signing in: the app is not the website (src/nav.ts).
  if (ctx === null) redirect('/login?next=%2Fd%2Fme');
  if (isOfficeRole(ctx.role)) redirect('/today');
  // A driver login linked to no driver: say so, rather than loop through sign-in.
  if (ctx.driverId === null) return <NotLinked ctx={ctx} />;

  const driver = asDriver(ctx);
  const today = new Date().toISOString().slice(0, 10);

  const [company, paperwork, loads] = await Promise.all([
    getCompany(ctx),
    myPaperwork(driver, today),
    myLoads(driver, { forPhone: true }),
  ]);

  return (
    <MeScreen
      name={ctx.name}
      email={ctx.email}
      company={company.name}
      paperwork={paperwork}
      loads={loads}
      companyId={ctx.companyId}
      driverId={ctx.driverId}
    />
  );
}
