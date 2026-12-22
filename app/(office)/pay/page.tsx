import {
  Amount,
  formatMoney,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  SummaryStrip,
} from '@/ui';
import { driverOnPage, requireSection } from '@/server/guard';
import { getContext } from '@/server/context';
import { DriverPayList } from './driver-pay';
import { canApprove, listSettlements } from '@/server/services/settlements';
import { PayActions } from './pay-actions';
import {
  isPayView,
  settlementsIn,
  SettlementsList,
  SettlementViews,
  type PayView,
} from './settlements-list';

/** A driver sees this section as their own Pay, in the menu and the tab alike. */
export async function generateMetadata() {
  const ctx = await getContext();
  return { title: ctx?.role === 'driver' ? 'Pay' : 'Driver pay' };
}

/**
 * Settlements (docs/spec/screens.md, row 10).
 *
 * The week builds itself when it closes; this is where somebody looks at the
 * two that need a decision and approves the rest. Nothing on this screen pays
 * anybody — the money leaves the bank outside TruckMates — so "Mark paid" is
 * a record of what the carrier did, not an instruction to anyone.
 */
export default async function PayPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string }>;
}) {
  const driver = await driverOnPage();
  if (driver !== null) return <DriverPayList ctx={driver} />;

  const ctx = await requireSection('pay');
  const { view: asked, period } = await searchParams;
  const view: PayView = asked !== undefined && isPayView(asked) ? asked : 'drafts';

  const [rows, mayApprove] = await Promise.all([listSettlements(ctx), canApprove(ctx)]);

  // The week the card led here for, or the most recent one there is.
  const periodStart =
    period ?? rows.find((row) => row.status === 'draft')?.periodStart ?? null;

  const thisWeek = periodStart === null ? [] : rows.filter((row) => row.periodStart === periodStart);
  const drafts = thisWeek.filter((row) => row.status === 'draft');
  const readyToApprove = drafts.filter((row) => row.exceptions.length === 0).length;
  const needALook = drafts.length - readyToApprove;
  // The whole week, whatever has been approved: approving somebody used to
  // make "Net this week" go down, as if their pay had left the week.
  const weekNet = thisWeek
    .filter((row) => row.status !== 'void')
    .reduce((total, row) => total + row.netCents, 0);
  const draftNet = drafts.reduce((total, row) => total + row.netCents, 0);

  const approvedIds = rows.filter((row) => row.status === 'approved').map((row) => row.id);

  const counts = {
    drafts: settlementsIn(rows, 'drafts').length,
    approved: settlementsIn(rows, 'approved').length,
    paid: settlementsIn(rows, 'paid').length,
    all: rows.length,
  };

  return (
    <>
      <PageHeader
        title="Driver pay"
        subtitle={
          periodStart === null
            ? 'Settlements for each pay period'
            : `Week of ${thisWeek[0]?.periodLabel ?? periodStart}`
        }
      >
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="To approve"
          value={String(drafts.length)}
          sub={drafts.length === 0 ? 'Nothing waiting' : 'Drafted and waiting'}
        />
        <Metric
          label="Net this week"
          value={<Amount cents={weekNet} decimals={false} />}
          sub={
            drafts.length === 0
              ? 'All of it approved'
              : `${formatMoney(draftNet, { decimals: false })} of it still to approve`
          }
        />
        <Metric
          label="Need a look"
          value={String(needALook)}
          sub={needALook === 0 ? 'Nothing to decide' : 'Open them before approving'}
          tone={needALook === 0 ? 'muted' : 'warning'}
        />
        <Metric
          label="Approved, not paid"
          value={String(approvedIds.length)}
          sub={approvedIds.length === 0 ? 'Nothing outstanding' : 'Waiting on the bank'}
        />
      </SummaryStrip>

      <PayActions
        periodStart={periodStart}
        readyToApprove={readyToApprove}
        approvedIds={approvedIds}
        canApprove={mayApprove}
      />

      <SettlementViews view={view} counts={counts} />

      <Panel label="Settlements">
        <PanelHeader title="Settlements" count={counts[view]} />
        <SettlementsList rows={rows} view={view} />
      </Panel>
    </>
  );
}
