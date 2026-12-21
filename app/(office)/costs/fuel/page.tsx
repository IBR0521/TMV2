import {
  Amount,
  Button,
  type Column,
  DataTable,
  EmptyState,
  Metric,
  Notice,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  SummaryStrip,
  Tabs,
} from '@/ui';
import { requireSection } from '@/server/guard';
import { listExpenses, listFuel, type FuelRow } from '@/server/services/costs';
import { listTrucks } from '@/server/services/fleet';
import { MatchFuel, type TruckChoice } from './match-fuel';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Fuel' };

/**
 * Fuel (docs/spec/screens.md, row 18): "Fuel-card imports and purchases,
 * unmatched first."
 *
 * Unmatched first because that is the only part anybody has to touch. Every
 * other row is already on its truck and its load, and a screen that makes
 * somebody scroll past four hundred of those to find six is a screen that
 * gets ignored until the quarter closes.
 */
function columnsFor(trucks: TruckChoice[], unmatched: boolean): Column<FuelRow>[] {
  return [
    { key: 'date', header: 'Day', render: (row) => dayWords(row.boughtOn) },
    { key: 'state', header: 'State', render: (row) => row.state },
    {
      key: 'where',
      header: 'Where',
      render: (row) => row.vendor ?? '—',
    },
    {
      key: 'truck',
      header: 'Truck',
      render: (row) =>
        unmatched ? (
          <MatchFuel fuelId={row.id} trucks={trucks} />
        ) : (
          [row.unit === null ? null : `Unit ${row.unit}`, row.driverName]
            .filter((part) => part !== null)
            .join(' · ') || '—'
        ),
    },
    {
      key: 'load',
      header: 'Load',
      render: (row) => (row.loadNumber === null ? '—' : `#${row.loadNumber}`),
    },
    {
      key: 'gallons',
      header: 'Gallons',
      align: 'right',
      render: (row) => row.gallons.toFixed(3),
    },
    {
      key: 'cpg',
      header: 'A gallon',
      align: 'right',
      render: (row) => <Amount cents={row.centsPerGallon} />,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <Amount cents={row.amountCents} />,
    },
  ];
}

export default async function FuelPage() {
  const ctx = await requireSection('costs');

  const today = new Date();
  const since = new Date(today.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);

  const [fuel, expenses, trucks] = await Promise.all([
    listFuel(ctx, since),
    listExpenses(ctx, since),
    listTrucks(ctx),
  ]);

  const choices: TruckChoice[] = trucks.map((truck) => ({
    id: truck.id,
    label: `Unit ${truck.unitNumber}`,
  }));

  const waiting = fuel.filter((row) => row.unmatched);
  const matched = fuel.filter((row) => !row.unmatched);

  const gallons = fuel.reduce((total, row) => total + row.gallons, 0);
  const spent = fuel.reduce((total, row) => total + row.amountCents, 0);
  const perGallon = gallons > 0 ? Math.round(spent / gallons) : 0;

  return (
    <>
      <PageHeader title="Fuel" subtitle="The last ninety days">
        <SearchField action="/search" />
        <Button href="/settings/import">Import a card file</Button>
      </PageHeader>

      <SummaryStrip>
        <Metric label="Spent" value={<Amount cents={spent} decimals={false} />} />
        <Metric
          label="Gallons"
          value={gallons === 0 ? '—' : gallons.toFixed(0)}
          sub={`${fuel.length} ${fuel.length === 1 ? 'purchase' : 'purchases'}`}
        />
        <Metric label="A gallon" value={<Amount cents={perGallon} />} />
        <Metric
          label="Waiting on a truck"
          value={String(waiting.length)}
          sub={waiting.length === 0 ? 'All matched' : 'Pick the truck below'}
          tone={waiting.length === 0 ? 'muted' : 'warning'}
        />
      </SummaryStrip>

      <Tabs
        items={[
          { label: 'Expenses', href: '/costs', count: expenses.length },
          { label: 'Fuel', href: '/costs/fuel', active: true, count: fuel.length },
          { label: 'IFTA', href: '/costs/ifta' },
        ]}
      />

      {waiting.length === 0 ? null : (
        <Notice tone="warning" label="Waiting on a truck">
          The fuel card wrote a unit nobody recognizes on{' '}
          {waiting.length === 1 ? 'one purchase' : `${waiting.length} purchases`}. Pick the truck
          and the load it was running that day is found with it.
        </Notice>
      )}

      {waiting.length === 0 ? null : (
        <Panel label="Waiting on a truck">
          <PanelHeader title="Waiting on a truck" count={waiting.length} />
          <DataTable
            columns={columnsFor(choices, true)}
            rows={waiting}
            rowKey={(row) => row.id}
          />
        </Panel>
      )}

      <Panel label="Fuel">
        <PanelHeader title="Matched" count={matched.length} />
        {matched.length === 0 ? (
          <EmptyState
            title="No fuel recorded yet"
            hint="Import a fuel-card file in Settings, or a driver photographs a receipt at the pump."
          />
        ) : (
          <DataTable
            columns={columnsFor(choices, false)}
            rows={matched}
            rowKey={(row) => row.id}
          />
        )}
      </Panel>
    </>
  );
}
