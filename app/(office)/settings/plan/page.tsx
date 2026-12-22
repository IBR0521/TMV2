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
import { FOUNDING_MONTHS, FOUNDING_PLACES, PAYING_IS_ON } from '@/domain/trial';
import { requireSection } from '@/server/guard';
import { planView } from '@/server/services/plan';
import { LEGAL } from '../../../(site)/legal';

export const metadata = { title: 'Plan and billing' };

/**
 * Plan and billing (docs/spec/screens.md, row 28).
 *
 * What the plan covers, what is being used against it, and — when the trial
 * is nearly up or a payment has failed — exactly what happens next and when.
 * The price is quoted from src/domain/pricing.ts, the one place it is set.
 * There is no public price page (owner's decision, 15 December 2026).
 *
 * The banner about a trial that is nearly up or a payment that failed is the
 * office shell's, on every screen; it is not repeated here.
 *
 * Paying is phase 8b: Paddle's checkout goes where the button says so. Until
 * it is switched on (PAYING_IS_ON), there is no button to press: the page says
 * how the free period carries on, and where to write.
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
  const founding = entitlements.plan === 'founding';

  return (
    <>
      <PageHeader title="Plan and billing" subtitle="What the plan covers, and what is being used">
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="Plan"
          value={
            founding && entitlements.status === 'trialing'
              ? 'Founding carrier'
              : (STATUS_WORDS[entitlements.status] ?? entitlements.status)
          }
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
          sub="A month, at the current price"
        />
      </SummaryStrip>

      <Panel label="What you may do">
        <PanelHeader
          title="What you may do"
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
              : PAYING_IS_ON
                ? 'Stopped until a plan is picked. Nothing has been deleted.'
                : 'Stopped until we switch it back on. Nothing has been deleted.'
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
          {PAYING_IS_ON ? (
            <Button disabled>Pick a plan</Button>
          ) : (
            <>
              <p className="m-0 text-13 text-text-muted max-w-xl">
                {founding
                  ? `You are one of the first ${FOUNDING_PLACES} carriers, so TruckMates is free for `
                    + `${FOUNDING_MONTHS} months. Paying is not switched on yet; before your free months `
                    + 'end we will agree with you what comes next. Nothing is charged unless you choose it.'
                  : 'Paying is not switched on yet. If your trial ends before it is, write to us and we '
                    + 'will keep your account going. Nothing is charged unless you choose it.'}
              </p>
              <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink>
            </>
          )}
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
