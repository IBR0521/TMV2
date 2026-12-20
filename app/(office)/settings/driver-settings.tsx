import { EmptyState, ListRow, PageHeader, Panel, PanelHeader, SplitRow, StatusChip } from '@/ui';
import { COMPLIANCE_KINDS, complianceKindLabel } from '@/domain/fleet';
import { dayWords } from '@/domain/time';
import type { Ctx } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { asDriver, myPaperwork } from '@/server/services/driver';
import { NotLinkedHere } from '../_driver/not-linked';
import { SendPaper } from '../_driver/send-paper';
import { AppearanceSetting } from './appearance';
import { SignOut } from './sign-out';

/** The two a driver carries and renews themselves; the rest belong to the truck. */
const RENEWABLE = COMPLIANCE_KINDS.filter((kind) => kind === 'cdl' || kind === 'medical').map(
  (kind) => ({ value: kind, label: complianceKindLabel(kind) }),
);

/**
 * Settings, for a driver on the website: who they are signed in as, the
 * licence and cards on their record with a way to send a renewal, light or
 * dark, and signing out. The app's Me screen (D5), as a website page.
 */
export async function DriverSettings({ ctx, now }: { ctx: Ctx; now: Date }) {
  const company = await getCompany(ctx);

  const header = (
    <PageHeader title="Settings" subtitle={`Signed in as ${ctx.email}`}>
      <SignOut />
    </PageHeader>
  );

  if (ctx.driverId === null) {
    return (
      <>
        {header}
        <NotLinkedHere companyName={company.name} />
        <AppearanceSetting />
      </>
    );
  }

  const paperwork = await myPaperwork(asDriver(ctx), now.toISOString().slice(0, 10));

  return (
    <>
      {header}

      <Panel label="You">
        <PanelHeader title="You" />
        <SplitRow title="Name" value={ctx.name} />
        <SplitRow title="Email" value={ctx.email} />
        <SplitRow title="Driving for" value={company.name} />
      </Panel>

      <Panel label="Your papers">
        <PanelHeader title="Your papers" count={paperwork.length} />
        {paperwork.length === 0 ? (
          <EmptyState title="Nothing on your record yet" hint="The office adds your licence and medical card." />
        ) : (
          paperwork.map((document) => (
            <ListRow
              key={document.id}
              label={document.label}
              title={document.expiresOn === null ? 'No expiry date yet' : `Expires ${dayWords(document.expiresOn)}`}
              action={
                document.expiry === null ? null : (
                  <StatusChip tone={document.expiry.state === 'ok' ? 'normal' : 'warning'}>
                    {document.expiry.label}
                  </StatusChip>
                )
              }
            />
          ))
        )}
        <SendPaper target={{ subject: 'me' }} kinds={RENEWABLE} first="cdl" companyId={ctx.companyId} />
      </Panel>

      <AppearanceSetting />
    </>
  );
}
