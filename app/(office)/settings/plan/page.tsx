import {
  Amount,
  Button,
  ListRow,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  SplitRow,
  StatusChip,
  SummaryStrip,
  TextLink,
} from '@/ui';
import {
  EXTRA_TRUCK_CENTS,
  INCLUDED_TRUCKS,
  money,
  MONTHLY_CENTS,
  MONTHS_FREE_ON_ANNUAL,
  yearlyFor,
} from '@/domain/pricing';
import { requireSection } from '@/server/guard';
import { planView } from '@/server/services/plan';

export const metadata = { title: 'Plan and billing' };

/**
 * Plan and billing (docs/spec/screens.md, row 28).
 *
 * What the plan covers, what is being used against it, and — when the trial
 * is nearly up or a payment has failed — exactly what happens next and when.
 * The published price is quoted from src/domain/pricing.ts, the same module
 * the public pricing page reads, so the two cannot disagree.
 *
 * The banner about a trial that is nearly up or a payment that failed is the
 * office shell's, on every screen; it is not repeated here.
 *
 * Paying is phase 8b: Paddle's checkout goes where the button says so.
 */
const STATUS_WORDS: Record<string, string> = {
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Payment failed',
  cancelled: 'Ended',
};

export default async function PlanPage() {
  const ctx = await requireSection('settings');
  const view = await planView(ctx);

  const { entitlements, access } = view;
  const overLimit = entitlements.status !== 'trialing' && view.activeTrucks > entitlements.truckLimit;
  const quotaLeft = Math.max(0, entitlements.aiQuota - view.documentsRead);

  return (
    <>
      <PageHeader title="Plan and billing" subtitle="What the plan covers, and what is being used">
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="Plan"
          value={STATUS_WORDS[entitlements.status] ?? entitlements.status}
          sub={
            access.state === 'trialing'
              ? `${access.daysLeft} ${access.daysLeft === 1 ? 'day' : 'days'} left`
              : access.state === 'grace'
                ? `${access.daysLeft} ${access.daysLeft === 1 ? 'day' : 'days'} to fix it`
                : access.state === 'locked'
                  ? 'Read-only'
                  : entitlements.plan
          }
          tone={access.state === 'active' || access.state === 'trialing' ? 'muted' : 'warning'}
        />
        <Metric
          label="Active trucks"
          value={`${view.activeTrucks} of ${entitlements.truckLimit}`}
          sub={overLimit ? 'Over the plan' : 'Parked trucks do not count'}
          tone={overLimit ? 'warning' : 'muted'}
        />
        <Metric
          label="Documents read"
          value={`${view.documentsRead} of ${entitlements.aiQuota}`}
          sub={quotaLeft === 0 ? 'Type the rest in by hand' : 'This month'}
          tone={quotaLeft === 0 ? 'warning' : 'muted'}
        />
        <Metric
          label="At this size"
          value={<Amount cents={view.monthlyCents} decimals={false} />}
          sub="A month, at the published price"
        />
      </SummaryStrip>

      <Panel label="What you may do">
        <PanelHeader
          title="What you may do"
          action={{ label: 'See the published price', href: '/pricing' }}
        />
        <SplitRow
          title="Reading and exporting"
          subtitle="Loads, invoices, settlements, documents, QuickBooks files"
          value={<StatusChip tone="idle">Always</StatusChip>}
        />
        <SplitRow
          title="Booking, dispatching, invoicing and paying"
          subtitle={
            access.canWrite
              ? 'Working normally'
              : 'Stopped until a plan is picked. Nothing has been deleted.'
          }
          value={
            access.canWrite ? (
              <StatusChip tone="idle">Working</StatusChip>
            ) : (
              <StatusChip tone="warning" dot>
                Read-only
              </StatusChip>
            )
          }
        />
        <SplitRow
          title="The driver app"
          subtitle="Stops, photographs and paperwork from the road"
          value={<StatusChip tone="idle">Always</StatusChip>}
        />
      </Panel>

      <Panel label="The price">
        <PanelHeader title="The price" />
        <ListRow
          label="Base"
          title={`${money(MONTHLY_CENTS)} a month, covering ${INCLUDED_TRUCKS} active trucks and as many people as you like.`}
        />
        <ListRow
          label="Each truck after that"
          title={`${money(EXTRA_TRUCK_CENTS)} a month, counted on active trucks only. Set a parked truck inactive and it stops counting.`}
        />
        <ListRow
          label="Paid yearly"
          title={`${MONTHS_FREE_ON_ANNUAL} months free — ${money(yearlyFor(view.activeTrucks))} a year at your size.`}
        />
        <div className="px-5 py-5 flex flex-wrap items-center justify-between gap-4">
          <p className="m-0 text-13 text-text-muted max-w-xl">
            Paying is not switched on yet: Paddle takes the money, handles US sales tax and gives
            you the receipts, and that arrives with the next release. Until then nothing is charged
            and nothing stops working for a trial that is still running.
          </p>
          <Button disabled>Pick a plan</Button>
        </div>
      </Panel>

      <Panel label="Your data">
        <PanelHeader title="Your data" />
        <ListRow
          label="Yours, whatever happens"
          title="Export everything from Import and export — invoices, payments and costs as QuickBooks files or spreadsheets — even while the account is read-only."
        />
        <div className="px-5 py-4">
          <TextLink href="/settings/import">Import and export</TextLink>
        </div>
      </Panel>
    </>
  );
}
