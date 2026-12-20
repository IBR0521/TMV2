import {
  Button,
  type Column,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  PanelHeader,
  SearchField,
  StatusChip,
  Tabs,
  TextLink,
} from '@/ui';
import { customerTypeLabel, paymentTermsLabel } from '@/domain/customers';
import { paySpeedLabel, type PayRecord } from '@/domain/pay-speed';
import { requireSection } from '@/server/guard';
import { listCustomers, type CustomerRow } from '@/server/services/customers';
import { ArchivedPanel } from '../_archive/archived-panel';
import { listFacilities } from '@/server/services/facilities';
import { getInvoicingSettings } from '@/server/services/invoicing-settings';
import { payRecordsFor } from '@/server/services/billing';

export const metadata = { title: 'Customers' };

/**
 * Brokers and shippers with their terms (docs/spec/screens.md, row 20).
 *
 * The scorecard on that row — pay speed, detention history — is read from
 * invoices and loads, so it arrives with phases 3 and 5. Nothing here stands
 * in for it.
 */
const columnsFor = (
  carrierDefault: number,
  pay: ReadonlyMap<string, PayRecord>,
): Column<CustomerRow>[] => [
  {
    key: 'name',
    header: 'Customer',
    render: (customer) => (
      <TextLink href={`/customers/${customer.id}`}>{customer.name}</TextLink>
    ),
  },
  { key: 'type', header: 'Type', render: (customer) => customerTypeLabel(customer.type) },
  { key: 'mc', header: 'MC', render: (customer) => customer.mcNumber ?? '—' },
  {
    key: 'billing',
    header: 'Billing',
    render: (customer) => customer.billingEmail ?? '—',
  },
  {
    key: 'contacts',
    header: 'Contacts',
    render: (customer) =>
      customer.contactCount === 0 ? '—' : String(customer.contactCount),
  },
  {
    key: 'send',
    header: 'Invoice',
    render: (customer) =>
      customer.sendMode === 'email' ? (
        <StatusChip tone="idle">We email it</StatusChip>
      ) : (
        <StatusChip tone="normal">Their portal</StatusChip>
      ),
  },
  {
    key: 'terms',
    header: 'Terms',
    align: 'right',
    render: (customer) => paymentTermsLabel(customer.paymentTermsDays, carrierDefault),
  },
  {
    // The scorecard the spec asks for on this row: what they actually do,
    // against what they agreed.
    key: 'pays',
    header: 'Pays in',
    align: 'right',
    render: (customer) => {
      const record = pay.get(customer.id);
      if (record === undefined) return '—';

      return record.verdict === 'slow' ? (
        <StatusChip tone="warning">{paySpeedLabel(record)}</StatusChip>
      ) : (
        paySpeedLabel(record)
      );
    },
  },
];

export default async function CustomersPage() {
  const ctx = await requireSection('customers');
  const today = new Date().toISOString().slice(0, 10);
  const [customers, facilities, settings] = await Promise.all([
    listCustomers(ctx),
    listFacilities(ctx),
    getInvoicingSettings(ctx),
  ]);

  // How each one pays, judged against their own terms — the carrier's default
  // where they have none.
  const pay = await payRecordsFor(
    ctx,
    today,
    new Map(
      customers.map((customer) => [
        customer.id,
        customer.paymentTermsDays ?? settings.defaultTermsDays,
      ]),
    ),
  );
  const empty = customers.length === 0;

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle={`${customers.length} ${customers.length === 1 ? 'customer' : 'customers'}`}
      >
        <SearchField action="/search" />
        {empty ? null : (
          <Button variant="primary" href="/customers/new">
            New customer
          </Button>
        )}
      </PageHeader>

      <Tabs
        items={[
          { label: 'Customers', href: '/customers', active: true, count: customers.length },
          { label: 'Facilities', href: '/customers/facilities', count: facilities.length },
        ]}
      />

      <Panel label="Customers">
        <PanelHeader title="Customers" count={customers.length} />

        {empty ? (
          <EmptyState
            title="No customers yet"
            hint="Add a broker or shipper, or import a list from Settings."
            action={
              <Button variant="primary" href="/customers/new">
                New customer
              </Button>
            }
          />
        ) : (
          <DataTable columns={columnsFor(settings.defaultTermsDays, pay)} rows={customers} rowKey={(customer) => customer.id} />
        )}
      </Panel>

      <ArchivedPanel ctx={ctx} kind="customer" />
    </>
  );
}
