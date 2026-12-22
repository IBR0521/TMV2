import { Amount, Button, formatMoney, Metric, PageHeader, Panel, PanelHeader, SearchField, SummaryStrip } from '@/ui';
import { AGING_BUCKETS } from '@/domain/invoice';
import { requireSection } from '@/server/guard';
import { aging, listInvoices } from '@/server/services/billing';
import { InvoicesList, InvoiceViews, isInvoiceView, type InvoiceView } from './invoices-list';

export const metadata = { title: 'Billing' };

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
  const overSixty = owed['61-90'] + owed['90+'];

  return (
    <>
      <PageHeader title="Billing" subtitle="Invoices, payments and what is owed">
        <SearchField action="/search" />
        <Button href="/billing/factoring">Factoring</Button>
        <Button href="/billing/payments">Payments</Button>
      </PageHeader>

      {/* Four, because a strip holds four (design/KIT.md): a fifth wrapped
          onto a row of its own and left the thing lopsided. The two oldest
          buckets are one column — past sixty days is one problem, not two,
          and the Overdue view below has them apart. */}
      <SummaryStrip>
        {/* The late columns add up to Owed only with what is not due yet,
            so that is said under it: without it a carrier saw $73,463 owed
            and $7,707 across the columns, and the rest seemed to vanish. */}
        <Metric
          label="Owed"
          value={<Amount cents={outstanding} decimals={false} />}
          sub={
            outstanding === 0
              ? undefined
              : owed.current === 0
                ? 'All of it past due'
                : `${formatMoney(owed.current, { decimals: false })} not due yet`
          }
        />
        <Metric label="1–30 days late" value={<Amount cents={owed['1-30']} decimals={false} />} />
        <Metric
          label="31–60 days late"
          value={<Amount cents={owed['31-60']} decimals={false} />}
          tone={owed['31-60'] > 0 ? 'warning' : 'muted'}
        />
        <Metric
          label="Over 60 days late"
          value={<Amount cents={overSixty} decimals={false} />}
          sub={overSixty === 0 ? undefined : 'Chase these first'}
          tone={overSixty > 0 ? 'warning' : 'muted'}
        />
      </SummaryStrip>

      <InvoiceViews rows={invoices} view={view} />

      <Panel label="Invoices">
        <PanelHeader title="Invoices" count={invoices.length} />
        <InvoicesList rows={invoices} view={view} />
      </Panel>
    </>
  );
}
