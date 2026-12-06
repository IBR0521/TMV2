import { notFound } from 'next/navigation';
import {
  Amount,
  Breadcrumb,
  Columns,
  MainColumn,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  StatusChip,
  SummaryStrip,
} from '@/ui';
import { customerTypeLabel, paymentTermsLabel } from '@/domain/customers';
import { requireSection } from '@/server/guard';
import { payRecordFor } from '@/server/services/billing';
import { getCustomer, listContacts } from '@/server/services/customers';
import { getInvoicingSettings } from '@/server/services/invoicing-settings';
import { CustomerForm } from '../customer-form';
import { ArchiveCustomer } from './archive';
import { Contacts, type ContactView } from './contacts';

export const metadata = { title: 'Customer' };

/**
 * The customer page (docs/spec/screens.md, row 21): contacts and terms.
 *
 * Loads, pay speed and detention history are on that row too and are read from
 * loads and invoices, so they arrive with phases 3 and 5. "New load", the
 * primary action the spec gives this screen, arrives with them — until loads
 * exist there is nothing for it to make.
 */
export default async function CustomerPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const ctx = await requireSection('customers');
  const { customerId } = await params;

  const customer = await getCustomer(ctx, customerId);
  if (customer === null) notFound();

  const today = new Date().toISOString().slice(0, 10);
  const [contacts, settings] = await Promise.all([
    listContacts(ctx, customerId),
    getInvoicingSettings(ctx),
  ]);

  // The scorecard (docs/spec/screens.md, row 21): how they pay, against what
  // they agreed to.
  const pay = await payRecordFor(
    ctx,
    customer.id,
    today,
    customer.paymentTermsDays ?? settings.defaultTermsDays,
  );
  const rows: ContactView[] = contacts.map((contact) => ({
    id: contact.id,
    name: contact.name,
    email: contact.email,
    phone: contact.phone,
  }));

  return (
    <>
      <Breadcrumb items={[{ label: 'Customers', href: '/customers' }, { label: customer.name }]} />

      <PageHeader
        title={customer.name}
        subtitle={`${customerTypeLabel(customer.type)} · ${paymentTermsLabel(customer.paymentTermsDays, settings.defaultTermsDays)}`}
        status={
          customer.sendMode === 'email' ? (
            <StatusChip tone="idle">We email the invoice</StatusChip>
          ) : (
            <StatusChip tone="normal">Their own portal</StatusChip>
          )
        }
      >
        <ArchiveCustomer customerId={customer.id} name={customer.name} />
      </PageHeader>

      <SummaryStrip>
        <Metric
          label="How they pay"
          value={pay.averageDays === null ? 'No history' : `${pay.averageDays} days`}
          sub={pay.words}
          tone={pay.verdict === 'slow' ? 'warning' : 'muted'}
        />
        <Metric
          label="Slowest"
          value={pay.slowestDays === null ? '—' : `${pay.slowestDays} days`}
          sub={`From ${pay.paidCount} paid ${pay.paidCount === 1 ? 'invoice' : 'invoices'}`}
        />
        <Metric
          label="Overdue now"
          value={<Amount cents={pay.overdueCents} />}
          sub={
            pay.overdueCount === 0
              ? 'Nothing past due'
              : `${pay.overdueCount} ${pay.overdueCount === 1 ? 'invoice' : 'invoices'} past due`
          }
          tone={pay.overdueCount === 0 ? 'muted' : 'warning'}
        />
      </SummaryStrip>

      <Columns>
        <MainColumn>
          <Panel label="Details">
            <PanelHeader title="Details" />
            <CustomerForm customer={customer} />
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="Contacts">
            <PanelHeader title="Contacts" count={rows.length} />
            <Contacts customerId={customer.id} contacts={rows} />
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
