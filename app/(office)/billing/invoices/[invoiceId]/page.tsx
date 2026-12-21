import { notFound } from 'next/navigation';
import {
  Amount,
  AmountRow,
  Breadcrumb,
  Cell,
  CellGroup,
  CellLabel,
  Columns,
  ListRow,
  MainColumn,
  Notice,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  SplitRow,
  StatusChip,
} from '@/ui';
import { chargeKindLabel } from '@/domain/load';
import { requireSection } from '@/server/guard';
import { getInvoice } from '@/server/services/billing';
import { listFactors } from '@/server/services/factoring';
import { InvoiceActions } from './invoice-actions';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Invoice' };

const STATUS_WORDS: Record<string, string> = {
  draft: 'Draft',
  sent: 'Sent',
  partly_paid: 'Part paid',
  paid: 'Paid',
  void: 'Void',
};

/**
 * One invoice: its lines, what has been paid against it, and the one thing to
 * do next (docs/spec/screens.md, row 7).
 *
 * The packet of documents and the factoring status arrive in 5b; what is here
 * is the bill itself and the money against it.
 */
export default async function InvoicePage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const ctx = await requireSection('billing');
  const { invoiceId } = await params;

  const today = new Date().toISOString().slice(0, 10);
  const [detail, factors] = await Promise.all([
    getInvoice(ctx, invoiceId, today),
    listFactors(ctx),
  ]);
  if (detail === null) notFound();

  const { invoice } = detail;

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Billing', href: '/billing' }, { label: invoice.invoiceNumber }]}
      />

      <PageHeader
        title={`Invoice ${invoice.invoiceNumber}`}
        subtitle={`${invoice.customerName ?? 'No customer'} · issued ${dayWords(invoice.issuedOn)} · due ${dayWords(invoice.dueOn)}`}
        status={
          invoice.overdue ? (
            <StatusChip tone="warning" dot>
              Overdue
            </StatusChip>
          ) : (
            <StatusChip tone="idle">{STATUS_WORDS[invoice.status] ?? invoice.status}</StatusChip>
          )
        }
      />

      {invoice.blockedReason === null ? null : (
        <Notice tone="warning" label="Not ready">
          {invoice.blockedReason}. The invoice stays in draft until the packet has it.
        </Notice>
      )}

      {detail.sentBy !== 'stand-in' ? null : (
        <Notice tone="warning" label="Not sent">
          Nothing left the building: no email account is set up yet, so this invoice was marked
          sent without being sent. Open the packet and send it yourself for now.
        </Notice>
      )}

      {detail.sentBy !== 'by hand' ? null : (
        <Notice label="Send it yourself">
          {detail.factored
            ? 'The factoring company has no submission email on file, so nothing was emailed. Open the packet and send it to them yourself.'
            : detail.throughPortal
              ? 'This customer takes invoices through their own portal, so nothing was emailed. The packet is ready to open and upload.'
              : `${invoice.customerName ?? 'This customer'} has no billing email on file, so nothing was emailed. Open the packet and send it to them yourself, or add their billing email on the customer's page for next time.`}
        </Notice>
      )}

      {detail.sentTo === null ? null : (
        <Notice label="Sent">Emailed to {detail.sentTo}.</Notice>
      )}

      {detail.voidReason === null ? null : (
        <Notice tone="warning" label="Void">
          {detail.voidReason}
        </Notice>
      )}

      <Columns>
        <MainColumn>
          <Panel label="Lines">
            <PanelHeader title="Lines" count={detail.lines.length} />
            {detail.lines.map((line) => (
              <SplitRow
                key={line.id}
                title={line.description}
                subtitle={
                  line.loadNumber === null
                    ? chargeKindLabel(line.kind)
                    : `${chargeKindLabel(line.kind)} · load #${line.loadNumber}`
                }
                value={<Amount cents={line.amountCents} />}
              />
            ))}

            <CellGroup>
              <Cell>
                <CellLabel>What it comes to</CellLabel>
                <AmountRow label="Subtotal" cents={detail.subtotalCents} />
                {detail.taxCents === 0 ? null : <AmountRow label="Tax" cents={detail.taxCents} />}
                <AmountRow label="Total" cents={invoice.totalCents} total />
              </Cell>
              <Cell>
                <CellLabel>Paid</CellLabel>
                <AmountRow label="Received" cents={invoice.paidCents} />
                <AmountRow label="Left" cents={invoice.balanceCents} total />
              </Cell>
            </CellGroup>

            <InvoiceActions
              invoiceId={invoice.id}
              status={invoice.status}
              blockedReason={invoice.blockedReason}
              hasPacket={detail.hasPacket}
              factors={factors.map((factor) => ({ id: factor.id, name: factor.name }))}
              factored={detail.factored}
            />
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="Packet">
            <PanelHeader title="Packet" count={detail.packetContents?.length ?? 0} />
            {detail.packetContents === null ? (
              <ListRow label="Not built" title="The packet is built when the invoice is sent" />
            ) : (
              detail.packetContents.map((part, index) => (
                <ListRow key={part} label={`${index + 1}`} title={part} />
              ))
            )}
          </Panel>

          <Panel label="Payments">
            <PanelHeader title="Payments" count={detail.payments.length} />
            {detail.payments.length === 0 ? (
              <ListRow label="Nothing yet" title="No money against this invoice" />
            ) : (
              detail.payments.map((payment) => (
                <ListRow
                  key={payment.id}
                  label={dayWords(payment.receivedOn)}
                  title={payment.reference ?? 'No reference'}
                  action={<Amount cents={payment.amountCents} />}
                />
              ))
            )}
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
