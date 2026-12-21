import { Amount, DataTable, EmptyState, StatusChip, Tabs, TextLink, type Column } from '@/ui';
import type { AgingBucket } from '@/domain/invoice';
import type { InvoiceRow } from '@/server/services/billing';
import { dayWords } from '@/domain/time';

/**
 * Every invoice, with AR aging as a view over the same rows.
 *
 * docs/spec/screens.md, row 6. The view is in the address, so it can be
 * bookmarked and sent to somebody — "the overdue ones" is a link, which is
 * what the spec means by a saved view. Nothing about lateness is stored: open,
 * overdue and the aging columns are all the same invoices read against today.
 */
export const INVOICE_VIEWS = ['open', 'overdue', 'draft', 'paid', 'all'] as const;

export type InvoiceView = (typeof INVOICE_VIEWS)[number];

export function isInvoiceView(value: string): value is InvoiceView {
  return (INVOICE_VIEWS as readonly string[]).includes(value);
}

const VIEW_WORDS: Record<InvoiceView, string> = {
  open: 'Open',
  overdue: 'Overdue',
  draft: 'Draft',
  paid: 'Paid',
  all: 'All',
};

const STATUS_WORDS: Record<InvoiceRow['status'], string> = {
  draft: 'Draft',
  sent: 'Sent',
  partly_paid: 'Part paid',
  paid: 'Paid',
  void: 'Void',
};

const AGING_WORDS: Record<AgingBucket, string> = {
  current: 'Not due yet',
  '1-30': '1–30 days',
  '31-60': '31–60 days',
  '61-90': '61–90 days',
  '90+': 'Over 90 days',
};

export function invoicesIn(rows: InvoiceRow[], view: InvoiceView): InvoiceRow[] {
  if (view === 'all') return rows;
  if (view === 'overdue') return rows.filter((row) => row.overdue);
  if (view === 'draft') return rows.filter((row) => row.status === 'draft');
  if (view === 'paid') return rows.filter((row) => row.status === 'paid');
  return rows.filter((row) => row.status === 'sent' || row.status === 'partly_paid');
}

const columns: Column<InvoiceRow>[] = [
  {
    key: 'number',
    header: 'Invoice',
    render: (row) => <TextLink href={`/billing/invoices/${row.id}`}>{row.invoiceNumber}</TextLink>,
  },
  { key: 'customer', header: 'Customer', render: (row) => row.customerName ?? 'Nobody yet' },
  {
    key: 'loads',
    header: 'Loads',
    render: (row) => (row.loadNumbers.length === 0 ? '—' : row.loadNumbers.join(', ')),
  },
  { key: 'due', header: 'Due', render: (row) => (row.overdue ? AGING_WORDS[row.aging] : dayWords(row.dueOn)) },
  { key: 'total', header: 'Total', align: 'right', render: (row) => <Amount cents={row.totalCents} /> },
  {
    key: 'balance',
    header: 'Left',
    align: 'right',
    render: (row) => <Amount cents={row.balanceCents} />,
  },
  {
    key: 'status',
    header: 'Status',
    align: 'right',
    render: (row) =>
      row.blockedReason !== null ? (
        <StatusChip tone="warning" dot>
          {row.blockedReason}
        </StatusChip>
      ) : row.overdue ? (
        <StatusChip tone="warning" dot>
          Overdue
        </StatusChip>
      ) : (
        <StatusChip tone="idle">{STATUS_WORDS[row.status]}</StatusChip>
      ),
  },
];

/**
 * The views, above the panel rather than inside it.
 *
 * A Panel insets every row it holds by 20px; Tabs draws flush, because on a
 * detail page it sits on the page itself. Inside a panel that left the tabs
 * hugging the border while the heading above them was indented, which is the
 * sort of thing nobody can name but everybody sees.
 */
export function InvoiceViews({ rows, view }: { rows: InvoiceRow[]; view: InvoiceView }) {
  const overdue = rows.filter((row) => row.overdue).length;

  return (
    <Tabs
      items={INVOICE_VIEWS.map((entry) => ({
        label: VIEW_WORDS[entry],
        href: `/billing?view=${entry}`,
        active: entry === view,
        count: entry === 'overdue' && overdue > 0 ? overdue : undefined,
      }))}
    />
  );
}

export function InvoicesList({ rows, view }: { rows: InvoiceRow[]; view: InvoiceView }) {
  const shown = invoicesIn(rows, view);

  return shown.length === 0 ? (
    <EmptyState
      title={view === 'overdue' ? 'Nothing is overdue' : 'Nothing here'}
      hint="An invoice is drafted when a load is delivered, and waits here to be sent."
    />
  ) : (
    <DataTable columns={columns} rows={shown} rowKey={(row) => row.id} />
  );
}
