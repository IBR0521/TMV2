import { DriverCaption, DriverCard, DriverScreen, InsetNote } from '@/ui';
import type { Ctx } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { SignOut } from '../(office)/settings/sign-out';

/**
 * A driver login with no driver behind it.
 *
 * It should not happen any more — accepting a driver invitation makes the
 * driver row (20261215000100) — but if it ever does, this says so and stops
 * there. Before, every driver screen sent such an account to sign in, sign-in
 * sent it to the office, and the office sent a driver back here: a loop the
 * browser only ended by giving up.
 */
export async function NotLinked({ ctx }: { ctx: Ctx }) {
  const company = await getCompany(ctx);

  return (
    <DriverScreen title="Not set up yet" tab="me" actions={<SignOut then="/login?next=%2Fd" />}>
      <DriverCard label="Not set up yet">
        <DriverCaption>{company.name}</DriverCaption>
        <div className="mt-1.5 text-16 font-semibold">You are signed in as {ctx.name}</div>
        <InsetNote>
          Your account is not linked to a driver at {company.name} yet, so there are no loads to
          show. Ask your office to open Fleet, find you under Drivers, and send you the invite from
          there.
        </InsetNote>
      </DriverCard>
    </DriverScreen>
  );
}
