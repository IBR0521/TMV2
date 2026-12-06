import {
  Amount,
  type Column,
  DataTable,
  EmptyState,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  SummaryStrip,
  Tabs,
} from '@/ui';
import { AGING_BUCKETS } from '@/domain/invoice';
import { requireRole } from '@/server/guard';
import { reports, type ReportRow } from '@/server/services/reports';
import { ExportReport } from './export-report';

export const metadata = { title: 'Reports' };

/**
 * Reports (docs/spec/screens.md, row 23).
 *
 * Four ways of grouping the same loads — by load, truck, driver and lane —
 * with revenue, cost and profit a mile on each, and the same figures the
 * Loads screen shows. Two screens disagreeing about what a load made would
 * make both useless.
 *
 * Profit a mile over a group is the group's profit over the group's miles,
 * never the average of the per-load figures: see src/domain/reports.ts.
 */
const VIEWS = ['load', 'truck', 'driver', 'lane'] as const;
type View = (typeof VIEWS)[number];

const VIEW_WORDS: Record<View, string> = {
  load: 'By load',
  truck: 'By truck',
  driver: 'By driver',
  lane: 'By lane',
};

const columns: Column<ReportRow>[] = [
  {
    key: 'what',
    header: 'What',
    render: (row) => (row.detail === null ? row.label : `${row.label} · ${row.detail}`),
  },
  {
    key: 'loads',
    header: 'Loads',
    align: 'right',
    render: (row) => String(row.loads),
  },
  {
    key: 'miles',
    header: 'Miles',
    align: 'right',
    render: (row) => (row.miles === 0 ? '—' : row.miles.toLocaleString()),
  },
  {
    key: 'revenue',
    header: 'Revenue',
    align: 'right',
    render: (row) => <Amount cents={row.revenueCents} decimals={false} />,
  },
  {
    key: 'cost',
    header: 'Cost',
    align: 'right',
    render: (row) => (
      <Amount cents={row.driverCents + row.fuelCents + row.otherCents} decimals={false} />
    ),
  },
  {
    key: 'profit',
    header: 'Profit',
    align: 'right',
    render: (row) => <Amount cents={row.profitCents} decimals={false} />,
  },
  {
    key: 'rpm',
    header: 'Revenue a mile',
    align: 'right',
    render: (row) => (row.revenuePerMileCents === null ? '—' : <Amount cents={row.revenuePerMileCents} />),
  },
  {
    key: 'ppm',
    header: 'Profit a mile',
    align: 'right',
    render: (row) => (row.profitPerMileCents === null ? '—' : <Amount cents={row.profitPerMileCents} />),
  },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; weeks?: string }>;
}) {
  const ctx = await requireRole('reports', ['owner', 'accounting']);
  const { view: asked, weeks: askedWeeks } = await searchParams;

  const view: View = VIEWS.includes(asked as View) ? (asked as View) : 'driver';
  const weeks = Number(askedWeeks) > 0 ? Math.min(52, Number(askedWeeks)) : 12;

  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - weeks * 7 * 86_400_000).toISOString().slice(0, 10);

  const all = await reports(ctx, from, to);

  const rows =
    view === 'truck'
      ? all.byTruck
      : view === 'driver'
        ? all.byDriver
        : view === 'lane'
          ? all.byLane
          : all.byLoad;

  const overdue = AGING_BUCKETS.filter((bucket) => bucket !== 'current').reduce(
    (total, bucket) => total + (all.owed[bucket] ?? 0),
    0,
  );

  return (
    <>
      <PageHeader title="Reports" subtitle={`The last ${weeks} weeks · delivered loads only`}>
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="Revenue"
          value={<Amount cents={all.total.revenueCents} decimals={false} />}
          sub={`${all.byLoad.length} ${all.byLoad.length === 1 ? 'load' : 'loads'}`}
        />
        <Metric label="Profit" value={<Amount cents={all.total.profitCents} decimals={false} />} />
        <Metric
          label="Profit a mile"
          value={
            all.total.profitPerMileCents === null ? (
              '—'
            ) : (
              <Amount cents={all.total.profitPerMileCents} />
            )
          }
          sub={all.total.miles === 0 ? 'No miles yet' : `${all.total.miles.toLocaleString()} miles`}
        />
        <Metric
          label="Overdue"
          value={<Amount cents={overdue} decimals={false} />}
          sub={overdue === 0 ? 'Nothing past due' : 'Chase these'}
          tone={overdue === 0 ? 'muted' : 'warning'}
        />
      </SummaryStrip>

      <Tabs
        items={VIEWS.map((entry) => ({
          label: VIEW_WORDS[entry],
          href: `/reports?view=${entry}&weeks=${weeks}`,
          active: entry === view,
        }))}
      />

      <ExportReport from={from} to={to} view={view} />

      <Panel label="Reports">
        <PanelHeader title={VIEW_WORDS[view]} count={rows.length} />
        {rows.length === 0 ? (
          <EmptyState
            title="Nothing delivered in this window"
            hint="Reports count delivered loads, because a load still on the road has not made anything yet."
          />
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.key} />
        )}
      </Panel>
    </>
  );
}
