import { redirect } from 'next/navigation';
import {
  Amount,
  Button,
  Columns,
  EmptyState,
  ListRow,
  MainColumn,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  SideColumn,
  SplitRow,
  SummaryStrip,
  MENU_BY_ROLE,
} from '@/ui';
import { wherever } from '@/server/guard';
import { getContext } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { remainingSetup } from '@/server/services/setup';
import { gaps } from '@/server/services/gaps';
import { listOpen } from '@/server/services/suggestions';
import { todaySummary, trucksNow } from '@/server/services/today';
import { GapList } from './gap-list';
import { SuggestionList } from './suggestion-list';
import { SuggestionsLive } from './suggestions-live';
import { TestEventButton } from './test-event-button';
import { DriverToday } from './driver-today';

export const metadata = { title: 'Today' };

function longDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone,
  }).format(now);
}

/**
 * Today, the whole of the approved screen (docs/spec/approved-mockups.md, 1).
 *
 * Three things, in the order somebody reads them: where the week stands, what
 * needs a decision, and what every truck is doing. The strip and the Trucks
 * panel waited for the phases that could fill them with real rows — loads in
 * 3, invoices in 5 — and nothing on them is an estimate.
 *
 * Above the inbox, while anything is missing, sits the short checklist the
 * signup flow promises. It is worked out from what is actually in the
 * company, so it disappears as the carrier fills it in — whether they did it
 * through the wizard or afterwards — and never has to be dismissed.
 */
export default async function TodayPage() {
  const ctx = await getContext();
  if (!ctx) redirect(await wherever());
  if (ctx.role === 'driver') return <DriverToday ctx={ctx} now={new Date()} />;

  const today = new Date().toISOString().slice(0, 10);

  const [company, suggestions, setup, summary, trucks] = await Promise.all([
    getCompany(ctx),
    listOpen(ctx),
    remainingSetup(ctx),
    todaySummary(ctx, today),
    trucksNow(ctx),
  ]);

  /*
   * The gaps: work nobody did, worked out from the records (part 2 of the
   * platform plan). Each role sees the ones it can close: invoices for whoever
   * has Billing, pay for whoever has Driver pay, PODs for everyone.
   */
  const menu: readonly string[] = MENU_BY_ROLE[ctx.role];
  const missing = (await gaps(ctx, suggestions)).filter((gap) =>
    gap.key.startsWith('invoice:') ? menu.includes('billing')
    : gap.key.startsWith('settlement:') ? menu.includes('pay')
    : true,
  );

  return (
    <>
      <PageHeader title="Today" subtitle={longDate(new Date(), company.timezone)}>
        <SearchField action="/search" />
        <TestEventButton />
        <Button variant="primary" href="/loads/new">
          New load
        </Button>
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="On the road"
          value={String(summary.inTransit)}
          sub={
            summary.runningLate > 0
              ? `${summary.runningLate} running late`
              : summary.willMiss > 0
                ? `${summary.willMiss} will miss a deadline`
                : summary.inTransit === 0
                  ? 'Nothing out'
                  : 'All on time'
          }
          tone={summary.runningLate + summary.willMiss === 0 ? 'muted' : 'warning'}
        />
        <Metric
          label="Delivered this week"
          value={String(summary.deliveredThisWeek)}
          sub={<Amount cents={summary.deliveredRevenueCents} decimals={false} />}
        />
        <Metric
          label="Ready to bill"
          value={<Amount cents={summary.readyToBillCents} decimals={false} />}
          sub={
            summary.readyToBillLoads === 0
              ? 'Nothing waiting'
              : `${summary.readyToBillLoads} ${summary.readyToBillLoads === 1 ? 'load' : 'loads'}`
          }
        />
        <Metric
          label="Overdue"
          value={<Amount cents={summary.overdueCents} decimals={false} />}
          sub={
            summary.overdueInvoices === 0
              ? 'Nothing past due'
              : `${summary.overdueInvoices} ${summary.overdueInvoices === 1 ? 'invoice' : 'invoices'}`
          }
          tone={summary.overdueCents === 0 ? 'muted' : 'warning'}
        />
      </SummaryStrip>

      {setup.length === 0 ? null : (
        <Panel label="Finish setting up">
          <PanelHeader title="Finish setting up" count={setup.length} />
          {setup.map((task) => (
            <ListRow
              key={task.key}
              label={task.title}
              title={task.detail}
              action={
                <Button size="sm" href={task.href}>
                  Do it
                </Button>
              }
            />
          ))}
        </Panel>
      )}

      <Columns>
        <MainColumn>
          {suggestions.length === 0 && missing.length > 0 ? null : (
            <Panel label="Needs you">
              {/* The same number as Today in the menu: the open cards. */}
              <PanelHeader title="Needs you" count={suggestions.length} action={{ label: 'Loads', href: '/loads' }} />
              {suggestions.length === 0 ? (
                <EmptyState
                  title="Nothing needs you"
                  hint="New loads, invoices to send and problems to fix show up here as they happen."
                />
              ) : (
                <SuggestionList rows={suggestions} />
              )}
            </Panel>
          )}

          {missing.length === 0 ? null : (
            <Panel label="Not done yet">
              {/*
               * Worked out from the records each time Today is read, so it is
               * counted here and not in the menu: the menu would have to read
               * every delivered load on every page.
               */}
              <PanelHeader title="Not done yet" count={missing.length} />
              <GapList rows={missing} firstIsPrimary={suggestions.length === 0} />
            </Panel>
          )}
        </MainColumn>

        <SideColumn>
          <Panel label="Trucks">
            <PanelHeader
              title="Trucks"
              count={trucks.length}
              action={{ label: 'Dispatch board', href: '/dispatch' }}
            />
            {trucks.length === 0 ? (
              <ListRow
                label="None yet"
                title="Add a truck and it shows here with what it is doing"
                action={
                  <Button size="sm" href="/fleet/units/new">
                    Add a truck
                  </Button>
                }
              />
            ) : (
              trucks.map((truck) => (
                <SplitRow
                  key={truck.truckId}
                  title={`Unit ${truck.unit}`}
                  subtitle={truck.driverName ?? 'No load on it'}
                  value={truck.words}
                  valueSub={truck.where ?? undefined}
                  tone={truck.late ? 'warning' : undefined}
                />
              ))
            )}
          </Panel>

        </SideColumn>
      </Columns>

      <SuggestionsLive companyId={ctx.companyId} />
    </>
  );
}
