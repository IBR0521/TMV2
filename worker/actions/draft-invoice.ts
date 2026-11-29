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

  const { delivered } = await deliveredLoadFor(companyId, loadId);

  // Only a missing POD stops it. The rest is said out loud so somebody can
  // chase it, which is what the packet is for.
  const blocked = delivered.blocked ? 'Missing POD' : null;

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
    blocked === null ? 'Check it and send it.' : 'It cannot be sent without a POD.',
    missing,
  ]
    .filter((part) => part !== null)
    .join(' ');

  const { error: cardError } = await db.from('suggestions').upsert(
    {
      company_id: companyId,
      type: 'load.delivered',
      title: blocked === null
        ? `Invoice ${invoice.invoice_number} is ready to send`
        : `Invoice ${invoice.invoice_number} is waiting on a POD`,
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
