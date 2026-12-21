import {
  Amount,
  Button,
  type Column,
  DataTable,
  EmptyState,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  StatusChip,
  SummaryStrip,
  Tabs,
} from '@/ui';
import { requireSection } from '@/server/guard';
import {
  expenseCategoryLabel,
  listExpenses,
  listFuel,
  truckCosts,
  type ExpenseRow,
} from '@/server/services/costs';
import { listDrivers, listTrucks } from '@/server/services/fleet';
import { ExpenseForm } from './expense-form';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Costs' };

/**
 * Expenses (docs/spec/screens.md, row 17).
 *
 * Everything the fleet spent that is not fuel on a card — tolls, scales,
 * repairs, the permit nobody remembers buying — with what it belongs to and
 * whose cost it is. Fuel has its own screen because IFTA needs more of it.
 *
 * The window is ninety days, which is a quarter: the same window the IFTA
 * screen files and the one a carrier thinks in.
 */
const columns: Column<ExpenseRow>[] = [
  { key: 'date', header: 'Day', render: (row) => dayWords(row.spentOn) },
  {
    key: 'what',
    header: 'What for',
    render: (row) => expenseCategoryLabel(row.category),
  },
  { key: 'vendor', header: 'Who was paid', render: (row) => row.vendor ?? '—' },
  {
    key: 'against',
    header: 'Against',
    render: (row) =>
      [
        row.unit === null ? null : `Unit ${row.unit}`,
        row.loadNumber === null ? null : `#${row.loadNumber}`,
        row.driverName,
      ]
        .filter((part) => part !== null)
        .join(' · ') || '—',
  },
  {
    key: 'whose',
    header: 'Whose',
    render: (row) =>
      row.reimburseDriver ? (
        <StatusChip tone="idle">
          {row.settlementNumber === null ? 'To pay back' : `Paid back · ${row.settlementNumber}`}
        </StatusChip>
      ) : row.deductDriver ? (
        <StatusChip tone="warning">
          {row.settlementNumber === null ? 'To charge' : `Charged · ${row.settlementNumber}`}
        </StatusChip>
      ) : (
        'The carrier'
      ),
  },
  {
    key: 'amount',
    header: 'Amount',
    align: 'right',
    render: (row) => <Amount cents={row.amountCents} />,
  },
  {
    key: 'edit',
    header: '',
    align: 'right',
    // One on a settlement is part of it now; the correction goes on the next.
    render: (row) =>
      row.settlementNumber !== null ? null : (
        <Button size="sm" href={`/costs?edit=${row.id}`}>
          Edit
        </Button>
      ),
  },
];

export default async function CostsPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const ctx = await requireSection('costs');
  const { edit } = await searchParams;

  const today = new Date();
  const since = new Date(today.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);

  const [expenses, fuel, trucks, drivers, perTruck] = await Promise.all([
    listExpenses(ctx, since),
    listFuel(ctx, since),
    listTrucks(ctx),
    listDrivers(ctx),
    truckCosts(ctx, since),
  ]);

  const editing =
    expenses.find((row) => row.id === edit && row.settlementNumber === null) ?? null;

  const spent = expenses.reduce((total, row) => total + row.amountCents, 0);
  const fuelSpent = fuel.reduce((total, row) => total + row.amountCents, 0);
  const owedToDrivers = expenses
    .filter((row) => row.reimburseDriver && row.settlementNumber === null)
    .reduce((total, row) => total + row.amountCents, 0);

  const miles = perTruck.reduce((total, truck) => total + truck.miles, 0);
  const driverPay = perTruck.reduce((total, truck) => total + truck.driverCents, 0);
  const perMile = miles > 0 ? Math.round((spent + fuelSpent + driverPay) / miles) : null;

  return (
    <>
      <PageHeader title="Costs" subtitle="The last ninety days">
        <SearchField action="/search" />
      </PageHeader>

      <SummaryStrip>
        <Metric label="Fuel" value={<Amount cents={fuelSpent} decimals={false} />} />
        <Metric label="Everything else" value={<Amount cents={spent} decimals={false} />} />
        <Metric
          label="Cost a mile"
          value={perMile === null ? '—' : <Amount cents={perMile} />}
          sub={
            miles === 0
              ? 'No delivered miles yet'
              : `With driver pay · ${miles.toLocaleString('en-US')} miles`
          }
        />
        <Metric
          label="Owed to drivers"
          value={<Amount cents={owedToDrivers} decimals={false} />}
          sub={owedToDrivers === 0 ? 'Nothing waiting' : 'On their next settlement'}
          tone={owedToDrivers === 0 ? 'muted' : 'warning'}
        />
      </SummaryStrip>

      <Tabs
        items={[
          { label: 'Expenses', href: '/costs', active: true, count: expenses.length },
          { label: 'Fuel', href: '/costs/fuel', count: fuel.length },
          { label: 'IFTA', href: '/costs/ifta' },
        ]}
      />

      <Panel label="Expenses">
        <PanelHeader title="Expenses" count={expenses.length} />
        {expenses.length === 0 ? (
          <EmptyState
            title="Nothing recorded yet"
            hint="Tolls, scales, repairs and anything else the fleet pays for. Fuel bought on a card has its own screen."
          />
        ) : (
          <DataTable columns={columns} rows={expenses} rowKey={(row) => row.id} />
        )}
      </Panel>

      <Panel label={editing === null ? 'Add a cost' : 'Change a cost'}>
        <PanelHeader title={editing === null ? 'Add a cost' : 'Change a cost'} />
        <ExpenseForm
          key={editing?.id ?? 'new'}
          editing={editing}
          trucks={trucks.map((truck) => ({ id: truck.id, label: `Unit ${truck.unitNumber}` }))}
          drivers={drivers.map((driver) => ({ id: driver.id, label: driver.name }))}
          today={today.toISOString().slice(0, 10)}
        />
      </Panel>

      <Panel label="Cost per truck">
        <PanelHeader title="Cost per truck" count={perTruck.length} />
        {perTruck.length === 0 ? (
          <EmptyState title="No trucks yet" hint="Add a truck and what it costs to run shows here." />
        ) : (
          <DataTable
            columns={[
              { key: 'unit', header: 'Truck', render: (row) => `Unit ${row.unit}` },
              {
                key: 'miles',
                header: 'Miles',
                align: 'right',
                render: (row) => (row.miles === 0 ? '—' : row.miles.toLocaleString()),
              },
              {
                key: 'driver',
                header: 'Driver pay',
                align: 'right',
                render: (row) => <Amount cents={row.driverCents} decimals={false} />,
              },
              {
                key: 'fuel',
                header: 'Fuel',
                align: 'right',
                render: (row) => <Amount cents={row.fuelCents} decimals={false} />,
              },
              {
                key: 'other',
                header: 'Everything else',
                align: 'right',
                render: (row) => <Amount cents={row.otherCents} decimals={false} />,
              },
              {
                key: 'cpm',
                header: 'A mile',
                align: 'right',
                render: (row) => (row.centsPerMile === null ? '—' : <Amount cents={row.centsPerMile} />),
              },
            ]}
            rows={perTruck}
            rowKey={(row) => row.truckId}
          />
        )}
      </Panel>
    </>
  );
}
