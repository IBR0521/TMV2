import { Amount, Breadcrumb, ListRow, PageHeader, Panel, PanelHeader, StatusChip } from '@/ui';
import { requireRole } from '@/server/guard';
import { listInvoices, listPayments } from '@/server/services/billing';
import { listCustomers } from '@/server/services/customers';
import { RecordPayment } from './record-payment';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Payments' };

/**
 * Money in (docs/spec/screens.md, row 8).
 *
 * The office and the owner only: a dispatcher sees the load, not the bank.
 */
export default async function PaymentsPage() {
  const ctx = await requireRole('billing', ['owner', 'accounting']);

  const today = new Date().toISOString().slice(0, 10);
  const [invoices, payments, customers] = await Promise.all([
    listInvoices(ctx, today),
    listPayments(ctx),
    listCustomers(ctx),
  ]);

  return (
    <>
      <Breadcrumb items={[{ label: 'Billing', href: '/billing' }, { label: 'Payments' }]} />

      <PageHeader title="Payments" subtitle="Record a cheque once and split it across invoices" />

      <Panel label="Record a payment">
        <PanelHeader title="Record a payment" />
        <RecordPayment
          invoices={invoices}
          customers={customers.map((customer) => ({ id: customer.id, name: customer.name }))}
          today={today}
        />
      </Panel>

      <Panel label="Received">
        <PanelHeader title="Received" count={payments.length} />
        {payments.length === 0 ? (
          <ListRow label="Nothing yet" title="No payments recorded" />
        ) : (
          payments.map((payment) => (
            <ListRow
              key={payment.id}
              label={`${dayWords(payment.receivedOn)} · ${payment.method}`}
              title={
                payment.invoiceNumbers.length === 0
                  ? `${payment.customerName ?? 'Somebody'} · nothing allocated`
                  : `${payment.customerName ?? 'Somebody'} · ${payment.invoiceNumbers.join(', ')}`
              }
              action={
                <>
                  {payment.voided ? <StatusChip tone="warning">Void</StatusChip> : null}
                  <Amount cents={payment.amountCents} />
                </>
              }
            />
          ))
        )}
      </Panel>
    </>
  );
}
