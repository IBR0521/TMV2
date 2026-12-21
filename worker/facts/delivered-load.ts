import { PACKET_KINDS, paperMissing, type HeldPaper } from '../../src/domain/paperwork';
import { serviceDb } from '../db';

/**
 * What a delivered load has, and what its invoice would be missing.
 *
 * docs/spec/flows.md, flow 3: "BOL missing from the packet — the invoice
 * stays in draft with the reason shown: 'Missing BOL'."
 *
 * Which documents stop an invoice going out is the carrier's own choice, in
 * Settings → Invoicing. A proof of delivery is the default, because that is
 * what a broker refuses an invoice without; a bill of lading can be added,
 * and plenty of loads never have a separate one. Everything missing is listed
 * either way, so somebody can chase it.
 */
export type DeliveredLoad = {
  loadId: string | null;
  loadNumber: string | null;
  customerName: string | null;
  billableCents: number;
  /** Document kinds the packet has not got. */
  missing: string[];
  /** True when one of the documents this carrier insists on is missing. */
  blocked: boolean;
  /** Which ones, in words. */
  blockedBy: string[];
  alreadyInvoiced: boolean;
};

const nothing: DeliveredLoad = {
  loadId: null,
  loadNumber: null,
  customerName: null,
  billableCents: 0,
  missing: [],
  blocked: false,
  blockedBy: [],
  alreadyInvoiced: false,
};

export async function deliveredLoadFor(
  companyId: string,
  loadId: string,
): Promise<{ delivered: DeliveredLoad }> {
  const db = serviceDb();

  const { data: load, error } = await db
    .from('loads')
    .select('id, load_number, customer_id, status')
    .eq('company_id', companyId)
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw new Error(`loads: ${error.message}`);
  if (load === null) return { delivered: nothing };

  const [charges, documents, invoiced, customer, settings] = await Promise.all([
    db
      .from('load_charges')
      .select('amount_cents, bill_customer')
      .eq('company_id', companyId)
      .eq('load_id', loadId),
    db
      .from('documents')
      .select('kind, extraction_status, retake')
      .eq('company_id', companyId)
      .eq('load_id', loadId),
    db
      .from('invoice_lines')
      .select('invoice_id, invoices!inner(status)')
      .eq('company_id', companyId)
      .eq('load_id', loadId)
      .neq('invoices.status', 'void')
      .limit(1),
    load.customer_id === null
      ? Promise.resolve({ data: null, error: null })
      : db
          .from('customers')
          .select('name')
          .eq('company_id', companyId)
          .eq('id', load.customer_id)
          .maybeSingle(),
    db.from('companies').select('invoice_requires').eq('id', companyId).single(),
  ]);

  if (settings.error) throw new Error(`companies: ${settings.error.message}`);
  if (charges.error) throw new Error(`load_charges: ${charges.error.message}`);
  if (documents.error) throw new Error(`documents: ${documents.error.message}`);
  if (invoiced.error) throw new Error(`invoice_lines: ${invoiced.error.message}`);

  // One rule with the office's invoice screen, src/domain/paperwork.ts.
  const papers: HeldPaper[] = documents.data.map((document) => ({
    kind: document.kind,
    extractionStatus: document.extraction_status,
    retake: document.retake,
  }));

  const missing = paperMissing(PACKET_KINDS, papers);

  // What this carrier insists on, which is a POD unless they have said
  // otherwise.
  const required: string[] = settings.data?.invoice_requires ?? ['pod'];
  const blocking = paperMissing(required, papers);

  return {
    delivered: {
      loadId: load.id,
      loadNumber: load.load_number,
      customerName: customer.data?.name ?? null,
      billableCents: charges.data
        .filter((charge) => charge.bill_customer)
        .reduce((total, charge) => total + charge.amount_cents, 0),
      missing,
      blocked: blocking.length > 0,
      blockedBy: blocking,
      alreadyInvoiced: (invoiced.data ?? []).length > 0,
    },
  };
}
