import { Notice, PageHeader, Panel, PanelHeader } from '@/ui';
import { requireSection } from '@/server/guard';
import { ACCOUNTS } from '@/domain/quickbooks';
import { Exporter } from './exporter';
import { Importer } from './importer';

export const metadata = { title: 'Import and export' };

/**
 * Import and export (docs/spec/screens.md, row 29).
 *
 * In: trucks, drivers and customers from a carrier's own spreadsheet. Out:
 * the books, as a file QuickBooks reads. TruckMates never talks to an
 * accounting package — two sets of books that disagree are worse than one set
 * and a file — so this is where the money leaves, through the carrier's own
 * hands (docs/spec/spec.md, External services).
 */
export default async function ImportPage() {
  const ctx = await requireSection('settings');
  const canExport = ctx.role === 'owner' || ctx.role === 'accounting';

  const today = new Date();
  const to = today.toISOString().slice(0, 10);
  // A quarter back, which is the window a bookkeeper works in.
  const from = new Date(today.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);

  return (
    <>
      <PageHeader
        title="Import and export"
        subtitle="Bring your fleet in from a spreadsheet; take the books out for QuickBooks."
      />

      <Importer />

      {!canExport ? null : (
        <Panel label="Export for QuickBooks">
          <PanelHeader title="Export for QuickBooks" />
          <Notice label="What is in it">
            Invoices that were sent, payments that were received and costs that were paid, in the
            window you pick. Drafts and voids stay out. The IIF file posts to {ACCOUNTS.receivable},{' '}
            {ACCOUNTS.income}, {ACCOUNTS.undeposited} and {ACCOUNTS.bank}; QuickBooks offers to
            create any account it does not recognise, and your bookkeeper renames them once.
          </Notice>
          <Exporter from={from} to={to} />
        </Panel>
      )}
    </>
  );
}
