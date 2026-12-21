import { Amount, DataTable, EmptyState, StatusChip, Tabs, TextLink, type Column } from '@/ui';
import type { SettlementRow } from '@/server/services/settlements';

/**
 * Every settlement, with the week in the address.
 *
 * docs/spec/screens.md, row 10: "This week's drafts and past pay runs."
 * Exceptions first, because the whole point of the screen is that nobody
 * reads eight settlements line by line — they look at the two that need a
 * decision and approve the rest.
 */
export const PAY_VIEWS = ['drafts', 'approved', 'paid', 'all'] as const;

export type PayView = (typeof PAY_VIEWS)[number];

export function isPayView(value: string): value is PayView {
  return (PAY_VIEWS as readonly string[]).includes(value);
}

const VIEW_WORDS: Record<PayView, string> = {
  drafts: 'To approve',
  approved: 'Approved',
  paid: 'Paid',
  all: 'All',
};

const STATUS_WORDS: Record<SettlementRow['status'], string> = {
  draft: 'Draft',
  approved: 'Approved',
  paid: 'Paid',
  void: 'Void',
};

export function settlementsIn(rows: SettlementRow[], view: PayView): SettlementRow[] {
  if (view === 'all') return rows;
  if (view === 'approved') return rows.filter((row) => row.status === 'approved');
  if (view === 'paid') return rows.filter((row) => row.status === 'paid');
  return rows.filter((row) => row.status === 'draft');
}

/** The ones somebody has to look at come first, then by driver. */
export function exceptionsFirst(rows: SettlementRow[]): SettlementRow[] {
  return [...rows].sort((a, b) => {
    const mine = b.exceptions.length > 0 ? 1 : 0;
    const theirs = a.exceptions.length > 0 ? 1 : 0;
    if (mine !== theirs) return mine - theirs;
    return a.driverName.localeCompare(b.driverName);
  });
}

/**
 * What a week left short, carried to the next one. Gross $0, taken off $45, net
 * $0 did not add up on its own; the column says where the $45 went. Only drawn
 * when some row has it, so an ordinary week keeps its six columns.
 */
const CARRIED: Column<SettlementRow> = {
  key: 'carried',
  header: 'To next week',
  align: 'right',
  render: (row) => (row.carriedOutCents === 0 ? '—' : <Amount cents={row.carriedOutCents} />),
};

const allColumns: Column<SettlementRow>[] = [
  {
    key: 'driver',
    header: 'Driver',
    render: (row) => <TextLink href={`/pay/${row.id}`}>{row.driverName}</TextLink>,
  },
  { key: 'number', header: 'Settlement', render: (row) => row.settlementNumber },
  { key: 'period', header: 'Week', render: (row) => row.periodLabel },
  {
    key: 'gross',
    header: 'Gross',
    align: 'right',
    render: (row) => <Amount cents={row.grossCents} />,
  },
  {
    key: 'deductions',
    header: 'Taken off',
    align: 'right',
    render: (row) => <Amount cents={row.deductionsCents} />,
  },
  { key: 'net', header: 'Net', align: 'right', render: (row) => <Amount cents={row.netCents} /> },
  CARRIED,
  {
    key: 'status',
    header: 'Status',
    align: 'right',
    render: (row) =>
      row.exceptions.length > 0 ? (
        <StatusChip tone="warning" dot>
          {row.exceptions.length === 1 ? 'Needs a look' : `${row.exceptions.length} to look at`}
        </StatusChip>
      ) : (
        <StatusChip tone={row.status === 'draft' ? 'idle' : 'normal'}>
          {STATUS_WORDS[row.status]}
        </StatusChip>
      ),
  },
];

/** The views, above the panel: Tabs draw flush and a Panel insets its rows. */
export function SettlementViews({
  view,
  counts,
}: {
  view: PayView;
  counts: Record<PayView, number>;
}) {
  return (
    <Tabs
      items={PAY_VIEWS.map((key) => ({
        label: VIEW_WORDS[key],
        href: key === 'drafts' ? '/pay' : `/pay?view=${key}`,
        active: key === view,
        count: counts[key],
      }))}
    />
  );
}

export function SettlementsList({
  rows,
  view,
}: {
  rows: SettlementRow[];
  view: PayView;
}) {
  const shown = exceptionsFirst(settlementsIn(rows, view));

  return (
    <>
      {shown.length === 0 ? (
        <EmptyState
          title={view === 'drafts' ? 'Nothing waiting to be approved' : 'Nothing here'}
          hint={
            view === 'drafts'
              ? 'Settlements are drafted when the week closes. Build this week to see them now.'
              : 'Change the view above to see other weeks.'
          }
        />
      ) : (
        <DataTable
          columns={
            shown.some((row) => row.carriedOutCents !== 0)
              ? allColumns
              : allColumns.filter((column) => column !== CARRIED)
          }
          rows={shown}
          rowKey={(row) => row.id}
        />
      )}
    </>
  );
}
