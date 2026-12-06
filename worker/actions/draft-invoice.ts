import { resolveTaxes } from '../../src/domain/invoice';
import { serviceDb } from '../db';
import { deliveredLoadFor } from '../facts/delivered-load';

/**
 * Drafting the invoice for a delivered load.
 *
 * The invoice itself is made by create_invoice_for_load, which does the
 * number, the invoice and its lines in one transaction. This adds the two
 * things only the worker knows: whether the packet is missing a document the
 * broker will want, and the card that tells the office it is ready.
 *
 * The card is made here rather than by the rule because it names the invoice,
 * and the invoice does not exist until this has run. A rule is a pure
 * function and cannot know a number that has not been issued yet.
 */
export type Drafted = { invoiceId: string; invoiceNumber: string; blocked: string | null };

export async function draftInvoiceForLoad(
  companyId: string,
  loadId: string,
): Promise<Drafted | { refused: string }> {
  const db = serviceDb();

  const { data: invoiceId, error } = await db.rpc('create_invoice_for_load', {
    p_load_id: loadId,
  });

  if (error) return { refused: error.message };
  if (typeof invoiceId !== 'string') return { refused: 'no invoice came back' };

  await applyCarrierTax(db, companyId, invoiceId);

  const { delivered } = await deliveredLoadFor(companyId, loadId);

  // What this carrier insists on, from Settings → Invoicing. Everything else
  // missing is said out loud so somebody can chase it, which is what the
  // packet listing is for.
  const blocked = delivered.blocked
    ? `Missing ${delivered.blockedBy.join(' and ')}`
    : null;

  const { data: invoice, error: readError } = await db
    .from('invoices')
    .select('invoice_number, total_cents')
    .eq('company_id', companyId)
    .eq('id', invoiceId)
    .single();

  if (readError) throw new Error(`invoices: ${readError.message}`);

  if (blocked !== null) {
    const { error: blockError } = await db
      .from('invoices')
      .update({ blocked_reason: blocked })
      .eq('company_id', companyId)
      .eq('id', invoiceId);

    if (blockError) throw new Error(`invoices: ${blockError.message}`);
  }

  const missing =
    delivered.missing.length === 0
      ? null
      : `The packet has no ${delivered.missing.join(' and no ')}.`;

  const detail = [
    blocked === null
      ? 'Check it and send it.'
      : `It cannot be sent without a ${delivered.blockedBy.join(' and a ')}.`,
    missing,
  ]
    .filter((part) => part !== null)
    .join(' ');

  const { error: cardError } = await db.from('suggestions').upsert(
    {
      company_id: companyId,
      type: 'load.delivered',
      // The spec words this card with the recipient on it (screens.md, Today):
      // whether it goes to the broker or to a factor is the thing somebody
      // decides by, and the invoice screen is where that choice is made.
      title: blocked === null
        ? delivered.customerName === null
          ? `Invoice ${invoice.invoice_number} is ready to send`
          : `Invoice ${invoice.invoice_number} is ready for ${delivered.customerName}`
        : `Invoice ${invoice.invoice_number} is waiting on paperwork`,
      detail,
      subject_type: 'invoice',
      subject_id: invoiceId,
      dedupe_key: `invoice.ready:${invoiceId}`,
      action_name: 'open_invoice',
      action_params: { invoiceId },
      status: 'open',
      resolved_at: null,
      resolved_by: null,
    },
    { onConflict: 'company_id,dedupe_key' },
  );

  if (cardError) throw new Error(`suggestions: ${cardError.message}`);

  return { invoiceId, invoiceNumber: invoice.invoice_number, blocked };
}

/**
 * The carrier's own tax, on an invoice the database function has just made.
 *
 * The same arithmetic the office path uses (src/server/services/billing.ts),
 * through the same domain function, because a tax-inclusive rate is backed
 * out one way and only one way. Most US carriers have no tax at all, in which
 * case nothing is written.
 */
async function applyCarrierTax(
  db: ReturnType<typeof serviceDb>,
  companyId: string,
  invoiceId: string,
): Promise<void> {
  const { data: company, error } = await db
    .from('companies')
    .select('tax_enabled, tax_rate_bp, tax_name, tax_inclusive')
    .eq('id', companyId)
    .single();

  if (error) throw new Error(`companies: ${error.message}`);
  if (!company.tax_enabled) return;

  const { data: invoice, error: readError } = await db
    .from('invoices')
    .select('subtotal_cents, customer_id')
    .eq('company_id', companyId)
    .eq('id', invoiceId)
    .single();

  if (readError) throw new Error(`invoices: ${readError.message}`);

  const taxes = resolveTaxes({
    amountCents: invoice.subtotal_cents,
    rules: [],
    defaults: {
      enabled: true,
      // Basis points on the column, a percentage in the domain, the way a
      // rate is written on a tax form.
      rate: company.tax_rate_bp / 100,
      name: company.tax_name,
      inclusive: company.tax_inclusive,
    },
    where: { customerId: invoice.customer_id },
  });

  const { error: stamped } = await db
    .from('invoices')
    .update({
      subtotal_cents: taxes.subtotalCents,
      tax_cents: taxes.taxCents,
      total_cents: taxes.totalCents,
    })
    .eq('company_id', companyId)
    .eq('id', invoiceId);

  if (stamped) throw new Error(`invoices: ${stamped.message}`);
}
