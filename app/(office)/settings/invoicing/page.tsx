import { Button, ListRow, PageHeader, Panel, PanelHeader, SearchField } from '@/ui';
import { requireRole } from '@/server/guard';
import { getInvoicingSettings, REQUIRABLE } from '@/server/services/invoicing-settings';
import { listFactors } from '@/server/services/factoring';
import { InvoicingForm } from './invoicing-form';

export const metadata = { title: 'Invoicing and factoring' };

/**
 * Settings → Invoicing and factoring (docs/spec/screens.md, row 27).
 *
 * The owner, not the whole office: invoice numbering and tax decide what goes
 * on every bill a carrier sends, and a wrong digit here is wrong on all of
 * them at once.
 *
 * The factoring companies themselves are edited on the Factoring screen,
 * beside the submissions they explain, rather than kept in two places.
 */
export default async function InvoicingSettingsPage() {
  const ctx = await requireRole('settings', ['owner']);

  const [settings, factors] = await Promise.all([getInvoicingSettings(ctx), listFactors(ctx)]);

  return (
    <>
      <PageHeader
        title="Invoicing and factoring"
        subtitle="Numbering, terms, tax, and what an invoice cannot go out without"
      >
        <SearchField action="/search" />
      </PageHeader>

      <Panel label="Invoicing">
        <PanelHeader title="Invoicing" />
        <InvoicingForm settings={settings} requirable={[...REQUIRABLE]} />
      </Panel>

      <Panel label="Factoring companies">
        <PanelHeader
          title="Factoring companies"
          count={factors.length}
          action={{ label: 'Factoring', href: '/billing/factoring' }}
        />
        {factors.length === 0 ? (
          <ListRow
            label="None yet"
            title="Add a factor on the Factoring screen to send invoices there"
            action={<Button size="sm" href="/billing/factoring">Factoring</Button>}
          />
        ) : (
          factors.map((factor) => (
            <ListRow
              key={factor.id}
              label={factor.rates}
              title={`${factor.name}${factor.submissionEmail === null ? '' : ` · ${factor.submissionEmail}`}`}
            />
          ))
        )}
      </Panel>
    </>
  );
}
