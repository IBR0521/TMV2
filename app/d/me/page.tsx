import { redirect } from 'next/navigation';
import { DriverCaption, DriverCard, DriverKeyValue, DriverScreen } from '@/ui';
import { isOfficeRole } from '@/domain/roles';
import { getContext } from '@/server/context';
import { getCompany } from '@/server/services/companies';

export const metadata = { title: 'Me' };

/**
 * D5, Me. Who is signed in, and the company they drive for.
 *
 * Expiring paperwork, notification setup and the Home Screen walkthrough are
 * phase 4b: all three need something this phase does not have — a camera for
 * a renewal, a push key, and an install prompt.
 */
export default async function MePage() {
  const ctx = await getContext();
  if (ctx === null) redirect('/login');
  if (isOfficeRole(ctx.role)) redirect('/today');

  // A driver can read their own company row and nothing else of it.
  const company = await getCompany(ctx);

  return (
    <DriverScreen title="Me" tab="me">
      <DriverCard label="You">
        <div className="font-medium">{ctx.name}</div>
        <DriverCaption>{ctx.email}</DriverCaption>
        <DriverKeyValue first label="Driving for" value={company.name} />
      </DriverCard>

      <DriverCard label="Not ready yet">
        <div className="font-medium">Your paperwork and alerts</div>
        <DriverCaption>
          Your CDL and medical card expiry dates, renewals you can photograph, and alerts for a
          new load are the next piece of work on this app.
        </DriverCaption>
      </DriverCard>
    </DriverScreen>
  );
}
