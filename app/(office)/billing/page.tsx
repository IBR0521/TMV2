import { Amount, Button, Metric, PageHeader, Panel, PanelHeader, SearchField, SummaryStrip } from '@/ui';
import { AGING_BUCKETS } from '@/domain/invoice';
import { requireSection } from '@/server/guard';
import { aging, listInvoices } from '@/server/services/billing';
import { InvoicesList, isInvoiceView, type InvoiceView } from './invoices-list';

export const metadata = { title: 'Billing' };

const BUCKET_WORDS: Record<string, string> = {
  current: 'Not due yet',
  '1-30': '1–30 days',
  '31-60': '31–60 days',
  '61-90': '61–90 days',
  '90+': 'Over 90',
};

/**
 * Invoices, and what is owed (docs/spec/screens.md, row 6).
 *
 * The aging strip across the top is the same invoices counted by how late
 * they are — worked out against today every time it is read, never stored,
 * because an "overdue" written down last Tuesday is a figure nobody can act
 * on (CLAUDE.md rule 3).
 */
export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const ctx = await requireSection('billing');
  const { view: asked } = await searchParams;
  const view: InvoiceView = asked !== undefined && isInvoiceView(asked) ? asked : 'open';

  const today = new Date().toISOString().slice(0, 10);
  const [invoices, owed] = await Promise.all([listInvoices(ctx, today), aging(ctx, today)]);

  const outstanding = AGING_BUCKETS.reduce((total, bucket) => total + owed[bucket], 0);

  return (
    <>
      <PageHeader title="Billing" subtitle="Invoices, payments and what is owed">
        <SearchField action="/search" />
        <Button href="/billing/factoring">Factoring</Button>
        <Button href="/billing/payments">Payments</Button>
      </PageHeader>

      <SummaryStrip>
        <Metric label="Owed" value={<Amount cents={outstanding} decimals={false} />} />
        {AGING_BUCKETS.filter((bucket) => bucket !== 'current').map((bucket) => (
          <Metric
            key={bucket}
            label={BUCKET_WORDS[bucket] ?? bucket}
            value={<Amount cents={owed[bucket]} decimals={false} />}
            tone={owed[bucket] > 0 && bucket !== '1-30' ? 'warning' : 'muted'}
          />
        ))}
      </SummaryStrip>

      <Panel label="Invoices">
        <PanelHeader title="Invoices" count={invoices.length} />
        <InvoicesList rows={invoices} view={view} />
      </Panel>
    </>
  );
}
