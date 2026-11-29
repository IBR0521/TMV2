import { Amount, Breadcrumb, EmptyState, Metric, PageHeader, Panel, PanelHeader, SummaryStrip } from '@/ui';
import { requireRole } from '@/server/guard';
import { listFactors, listSubmissions } from '@/server/services/factoring';
import { Factors } from './factors';
import { Submissions } from './submissions';

export const metadata = { title: 'Factoring' };

/**
 * Factoring (docs/spec/screens.md, row 9): what is with the factor, what they
 * advanced, and what they are still holding.
 */
export default async function FactoringPage() {
  const ctx = await requireRole('billing', ['owner', 'accounting']);

  const [factors, submissions] = await Promise.all([listFactors(ctx), listSubmissions(ctx)]);

  const waiting = submissions.filter(
    (row) => row.status === 'submitted' || row.status === 'advanced',
  );
  const advanced = waiting.reduce((total, row) => total + row.advanceCents, 0);
  const held = waiting.reduce((total, row) => total + row.reserveCents, 0);
  const fees = submissions.reduce((total, row) => total + row.feeCents, 0);

  return (
    <>
      <Breadcrumb items={[{ label: 'Billing', href: '/billing' }, { label: 'Factoring' }]} />

      <PageHeader title="Factoring" subtitle="What the factor has paid, and what it is holding" />

      <SummaryStrip>
        <Metric label="Advanced" value={<Amount cents={advanced} decimals={false} />} />
        <Metric label="They are holding" value={<Amount cents={held} decimals={false} />} />
        <Metric label="Fees so far" value={<Amount cents={fees} decimals={false} />} />
      </SummaryStrip>

      <Panel label="With the factor">
        <PanelHeader title="With the factor" count={submissions.length} />
        {submissions.length === 0 ? (
          <EmptyState
            title="Nothing with a factor"
            hint="Send an invoice to a factoring company from the invoice itself."
          />
        ) : (
          <Submissions rows={submissions} />
        )}
      </Panel>

      <Panel label="Factoring companies">
        <PanelHeader title="Factoring companies" count={factors.length} />
        <Factors factors={factors} />
      </Panel>
    </>
  );
}
