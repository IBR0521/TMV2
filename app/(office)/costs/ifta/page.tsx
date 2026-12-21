import {
  Amount,
  type Column,
  DataTable,
  EmptyState,
  ListRow,
  Metric,
  Notice,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  StatusChip,
  SummaryStrip,
  Tabs,
  TextLink,
} from '@/ui';
import { previousQuarter, quarterLabel, type IftaLine, returnLeftOut } from '@/domain/ifta';
import { requireSection } from '@/server/guard';
import { listExpenses, listFuel } from '@/server/services/costs';
import {
  getIftaReport,
  listIftaReports,
  quarterWithSomethingIn,
} from '@/server/services/ifta';
import { IftaActions } from './ifta-actions';

export const metadata = { title: 'IFTA' };

/**
 * IFTA (docs/spec/screens.md, row 19): "Quarters, miles and gallons per
 * state, report."
 *
 * The quarter on screen is the one that can be filed — the one that has just
 * ended — unless somebody asks for another. A draft is worked out again every
 * time it is opened, so entering a load's state miles or importing a fuel
 * file shows up at once; a filed return is what was sent and never moves.
 */
const columns: Column<IftaLine>[] = [
  { key: 'state', header: 'Jurisdiction', render: (line) => line.state },
  {
    key: 'miles',
    header: 'Miles',
    align: 'right',
    render: (line) => line.miles.toLocaleString(),
  },
  {
    key: 'burned',
    header: 'Taxable gallons',
    align: 'right',
    render: (line) => line.taxableGallons.toFixed(3),
  },
  {
    key: 'bought',
    header: 'Tax-paid gallons',
    align: 'right',
    render: (line) => line.purchasedGallons.toFixed(3),
  },
  {
    key: 'rate',
    header: 'Rate',
    align: 'right',
    render: (line) =>
      line.rate === null ? (
        <StatusChip tone="warning">No rate</StatusChip>
      ) : (
        `$${line.rate.toFixed(4)}`
      ),
  },
  {
    key: 'tax',
    header: 'Tax due',
    align: 'right',
    render: (line) => <Amount cents={line.taxCents} />,
  },
];

export default async function IftaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const ctx = await requireSection('costs');
  const { q } = await searchParams;

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const asked = q?.match(/^(\d{4})-([1-4])$/);

  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);

  const [reports, fuel, expenses, withSomething] = await Promise.all([
    listIftaReports(ctx),
    listFuel(ctx, since),
    listExpenses(ctx, since),
    quarterWithSomethingIn(ctx, today),
  ]);

  // The quarter asked for, else the last one that has anything in it, else
  // the one that has just ended. A carrier opening this screen should not
  // have to work out which quarter to look at.
  const wanted = asked
    ? { year: Number(asked[1]), quarter: Number(asked[2]) }
    : (withSomething ?? previousQuarter(today));

  const chosen =
    reports.find((row) => row.year === wanted.year && row.quarter === wanted.quarter) ?? null;

  const detail = chosen === null ? null : await getIftaReport(ctx, chosen.id);
  const quarter = detail?.quarter ?? null;

  // What the return leaves out. Found in review (22 December 2026): a $34.61
  // credit and a bright "Mark filed" while four states had no rate loaded,
  // which reads as finished when it is not.
  const unfinished = returnLeftOut(
    quarter?.missingRates ?? [],
    detail?.loadsWithoutMiles.length ?? 0,
  );

  return (
    <>
      <PageHeader title="IFTA" subtitle={quarterLabel(wanted)}>
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="Miles"
          value={quarter === null ? '—' : quarter.totalMiles.toLocaleString()}
          sub={quarter === null ? 'Not built yet' : `${quarter.lines.length} jurisdictions`}
        />
        <Metric
          label="Gallons"
          value={quarter === null ? '—' : quarter.totalGallons.toFixed(0)}
        />
        <Metric
          label="Miles a gallon"
          value={quarter === null ? '—' : quarter.fleetMpg.toFixed(2)}
          sub={
            quarter === null || quarter.missing === null
              ? 'The fleet’s own'
              : quarter.missing === 'fuel'
                ? 'A stand-in: no fuel recorded'
                : quarter.missing === 'miles'
                  ? 'A stand-in: no miles by state yet'
                  : 'A stand-in: nothing recorded yet'
          }
          tone={quarter?.mpgEstimated === true ? 'warning' : 'muted'}
        />
        <Metric
          label={quarter !== null && quarter.netTaxCents < 0 ? 'Credit' : 'Tax due'}
          value={quarter === null ? '—' : <Amount cents={Math.abs(quarter.netTaxCents)} />}
          sub={unfinished ?? undefined}
          tone={unfinished === null ? undefined : 'warning'}
        />
      </SummaryStrip>

      <Tabs
        items={[
          { label: 'Expenses', href: '/costs', count: expenses.length },
          { label: 'Fuel', href: '/costs/fuel', count: fuel.length },
          { label: 'IFTA', href: '/costs/ifta', active: true },
        ]}
      />

      <IftaActions
        reportId={chosen?.id ?? null}
        label={quarterLabel(wanted)}
        year={wanted.year}
        quarter={wanted.quarter}
        filed={chosen?.status === 'filed'}
        unfinished={unfinished}
      />

      {quarter === null || quarter.missingRates.length === 0 ? null : (
        <Notice tone="warning" label="No rate for these">
          Nothing is worked out for {quarter.missingRates.join(', ')}: there is no published rate
          loaded for {quarterLabel(wanted)}. The miles and gallons are right; the tax on them is
          not counted until the rates are there.
        </Notice>
      )}

      {detail === null || detail.loadsWithoutMiles.length === 0 ? null : (
        <Notice tone="warning" label="Loads with no state miles">
          {detail.loadsWithoutMiles.length}{' '}
          {detail.loadsWithoutMiles.length === 1 ? 'load has' : 'loads have'} no miles split by
          state, so they count for nothing here and the return is not complete until they do.
        </Notice>
      )}

      <Panel label="The return">
        <PanelHeader
          title="By jurisdiction"
          count={quarter?.lines.length ?? 0}
          action={
            chosen?.status === 'filed'
              ? undefined
              : { label: 'Loads', href: '/loads' }
          }
        />
        {quarter === null || quarter.lines.length === 0 ? (
          <EmptyState
            title={chosen === null ? 'Not built yet' : 'Nothing in this quarter'}
            hint={
              chosen === null
                ? 'Build the quarter and every state the fleet ran in shows here.'
                : 'No miles and no fuel were recorded in these three months.'
            }
          />
        ) : (
          <DataTable columns={columns} rows={quarter.lines} rowKey={(line) => line.state} />
        )}
      </Panel>

      <Panel label="Quarters">
        <PanelHeader title="Quarters" count={reports.length} />
        {reports.length === 0 ? (
          <ListRow label="None yet" title="A quarter is built when it ends, or when you ask" />
        ) : (
          reports.map((report) => (
            <ListRow
              key={report.id}
              label={report.status === 'filed' ? `Filed · ${report.filedAt?.slice(0, 10)}` : 'Draft'}
              title={
                <TextLink href={`/costs/ifta?q=${report.year}-${report.quarter}`}>
                  {report.label}
                </TextLink>
              }
              action={<Amount cents={report.netTaxCents} />}
            />
          ))
        )}
      </Panel>
    </>
  );
}
