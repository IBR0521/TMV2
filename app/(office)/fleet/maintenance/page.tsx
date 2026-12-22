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
  TextLink,
} from '@/ui';
import { workOrderStatusLabel } from '@/domain/maintenance';
import { requireSection } from '@/server/guard';
import {
  listSchedules,
  listWorkOrders,
  type ScheduleRow,
  type WorkOrderRow,
} from '@/server/services/maintenance';
import { PlanService } from './plan-service';
import { WorkOrderActions } from './work-order-actions';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Maintenance' };

/**
 * Maintenance (docs/spec/screens.md, row 16): "What's due across the fleet;
 * open work orders", primary "New work order".
 *
 * Two lists, in the order the shop sees them: what is coming round, and what
 * is already booked. A schedule that has an open work order against it says
 * so rather than offering to open a second one.
 *
 * The due chip is the only coloured thing on the screen, and only when
 * something is actually due (design/KIT.md: orange only for problems, always
 * with words).
 */
/** "Unit 104" or "Trailer V520": a trailer has no unit number on a truck. */
function unitWords(row: { unitType: 'truck' | 'trailer'; unit: string }): string {
  return `${row.unitType === 'trailer' ? 'Trailer' : 'Unit'} ${row.unit}`;
}

function everyWords(row: ScheduleRow): string {
  const miles = row.intervalMiles === null ? null : `${row.intervalMiles.toLocaleString('en-US')} miles`;
  const days =
    row.intervalDays === null
      ? null
      : row.intervalDays % 365 === 0
        ? `${row.intervalDays / 365} year${row.intervalDays === 365 ? '' : 's'}`
        : `${row.intervalDays} days`;

  return [miles, days].filter((part) => part !== null).join(' or ');
}

const DUE_COLUMNS: Column<ScheduleRow>[] = [
  {
    key: 'unit',
    header: 'Unit',
    render: (row) => <TextLink href={`/fleet/units/${row.unitId}`}>{unitWords(row)}</TextLink>,
  },
  { key: 'task', header: 'Service', render: (row) => row.task },
  { key: 'every', header: 'Every', render: (row) => everyWords(row) },
  {
    key: 'last',
    header: 'Last done',
    render: (row) =>
      [
        row.lastDoneOn === null ? null : dayWords(row.lastDoneOn),
        row.lastDoneOdometer === null
          ? null
          : `${row.lastDoneOdometer.toLocaleString('en-US')} mi`,
      ]
        .filter((part) => part !== null)
        .join(' · ') || 'Never',
  },
  {
    key: 'due',
    header: 'Due',
    render: (row) =>
      row.due.state === 'ok' ? (
        <StatusChip tone="idle">{row.due.label}</StatusChip>
      ) : (
        <StatusChip tone={row.due.state === 'soon' ? 'normal' : 'warning'} dot>
          {row.due.label}
        </StatusChip>
      ),
  },
  {
    key: 'do',
    header: '',
    align: 'right',
    render: (row) =>
      row.openWorkOrderId === null ? (
        <PlanService scheduleId={row.id} />
      ) : (
        <TextLink href={`/fleet/maintenance/new?id=${row.openWorkOrderId}`}>Booked in</TextLink>
      ),
  },
];

const WORK_COLUMNS: Column<WorkOrderRow>[] = [
  { key: 'opened', header: 'Opened', render: (row) => dayWords(row.openedOn) },
  {
    key: 'unit',
    header: 'Unit',
    render: (row) => <TextLink href={`/fleet/units/${row.unitId}`}>{unitWords(row)}</TextLink>,
  },
  { key: 'what', header: 'What', render: (row) => row.description },
  { key: 'vendor', header: 'Shop', render: (row) => row.vendor ?? '—' },
  {
    key: 'status',
    header: 'Status',
    render: (row) =>
      row.status === 'in_progress' ? (
        <StatusChip tone="warning" dot>
          {workOrderStatusLabel(row.status)}
        </StatusChip>
      ) : (
        <StatusChip tone="idle">{workOrderStatusLabel(row.status)}</StatusChip>
      ),
  },
  {
    key: 'cost',
    header: 'Cost',
    align: 'right',
    render: (row) => (row.costCents === 0 ? '—' : <Amount cents={row.costCents} />),
  },
  {
    key: 'do',
    header: '',
    align: 'right',
    render: (row) => <WorkOrderActions workOrderId={row.id} />,
  },
];

export default async function MaintenancePage() {
  const ctx = await requireSection('fleet');

  const [schedules, open] = await Promise.all([listSchedules(ctx), listWorkOrders(ctx, 'open')]);

  const overdue = schedules.filter((row) => row.due.state === 'overdue');
  // "Book these in" is about the ones nobody has booked: counting one that is
  // already in the shop asked for a second work order.
  const unbooked = overdue.filter((row) => row.openWorkOrderId === null);
  const due = schedules.filter((row) => row.due.state === 'due');
  const inShop = open.filter((row) => row.status === 'in_progress');
  const booked = open.reduce((total, row) => total + row.costCents, 0);

  return (
    <>
      <PageHeader title="Maintenance" subtitle="What is due, and what is booked in">
        <SearchField action="/search" />
        <Button variant="primary" href="/fleet/maintenance/new">
          New work order
        </Button>
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="Overdue"
          value={String(overdue.length)}
          sub={
            overdue.length === 0
              ? 'Nothing past due'
              : unbooked.length === 0
                ? 'All booked in'
                : unbooked.length === overdue.length
                  ? 'Book these in'
                  : `${unbooked.length} still to book in`
          }
          tone={overdue.length === 0 ? 'muted' : 'warning'}
        />
        <Metric label="Due now" value={String(due.length)} sub="Inside 500 miles or a week" />
        <Metric
          label="In the shop"
          value={String(inShop.length)}
          sub={`${open.length} open work ${open.length === 1 ? 'order' : 'orders'}`}
        />
        <Metric
          label="Quoted"
          value={<Amount cents={booked} decimals={false} />}
          sub="On the open work orders"
        />
      </SummaryStrip>

      <Tabs
        items={[
          { label: 'Drivers', href: '/fleet' },
          { label: 'Trucks and trailers', href: '/fleet/units' },
          { label: 'Maintenance', href: '/fleet/maintenance', active: true, count: schedules.length },
        ]}
      />

      <Panel label="What is due">
        <PanelHeader
          title="What is due"
          count={schedules.length}
          action={{ label: 'Add a schedule', href: '/fleet/maintenance/schedules/new' }}
        />
        {schedules.length === 0 ? (
          <EmptyState
            title="No service schedules yet"
            hint="Say how often each truck needs an oil change or an inspection, and what is due shows here every morning."
            action={
              <Button href="/fleet/maintenance/schedules/new">Add a schedule</Button>
            }
          />
        ) : (
          <DataTable columns={DUE_COLUMNS} rows={schedules} rowKey={(row) => row.id} />
        )}
      </Panel>

      <Panel label="Open work orders">
        <PanelHeader title="Open work orders" count={open.length} />
        {open.length === 0 ? (
          <EmptyState
            title="Nothing in the shop"
            hint="A work order holds what the shop is doing and what it cost. Finishing one posts the cost against the truck."
          />
        ) : (
          <DataTable columns={WORK_COLUMNS} rows={open} rowKey={(row) => row.id} />
        )}
      </Panel>
    </>
  );
}
