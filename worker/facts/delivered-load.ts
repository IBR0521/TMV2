import { serviceDb } from '../db';

/**
 * What a delivered load has, and what its invoice would be missing.
 *
 * docs/spec/flows.md, flow 3: "BOL missing from the packet — the invoice
 * stays in draft with the reason shown: 'Missing BOL'."
 *
 * Only a proof of delivery actually stops an invoice going out. A rate con
 * and a bill of lading are listed when they are not there, because the packet
 * is thinner without them and somebody may want to chase one, but plenty of
 * loads never have a separate BOL and blocking those would mean a carrier
 * never invoicing them. Which documents a carrier insists on is theirs to
 * choose in Settings, in 5b.
 */
export type DeliveredLoad = {
  loadId: string | null;
  loadNumber: string | null;
  customerName: string | null;
  billableCents: number;
  /** Document kinds the packet has not got. */
  missing: string[];
  /** True when a proof of delivery is among them. */
  blocked: boolean;
  alreadyInvoiced: boolean;
};

const nothing: DeliveredLoad = {
  loadId: null,
  loadNumber: null,
  customerName: null,
  billableCents: 0,
  missing: [],
  blocked: false,
  alreadyInvoiced: false,
};

const WANTED = ['pod', 'rate_con', 'bol'] as const;
const WORDS: Record<string, string> = {
  pod: 'POD',
  rate_con: 'rate con',
  bol: 'BOL',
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

  const [charges, documents, invoiced, customer] = await Promise.all([
    db
      .from('load_charges')
      .select('amount_cents, bill_customer')
      .eq('company_id', companyId)
      .eq('load_id', loadId),
    db
      .from('documents')
      .select('kind, extraction_status')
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
  ]);

  if (charges.error) throw new Error(`load_charges: ${charges.error.message}`);
  if (documents.error) throw new Error(`documents: ${documents.error.message}`);
  if (invoiced.error) throw new Error(`invoice_lines: ${invoiced.error.message}`);

  // A document that could not be read is not one the broker can read either.
  const have = new Set(
    documents.data
      .filter((document) => document.extraction_status !== 'failed')
      .map((document) => document.kind),
  );

  const missing = WANTED.filter((kind) => !have.has(kind)).map((kind) => WORDS[kind] ?? kind);

  return {
    delivered: {
      loadId: load.id,
      loadNumber: load.load_number,
      customerName: customer.data?.name ?? null,
      billableCents: charges.data
        .filter((charge) => charge.bill_customer)
        .reduce((total, charge) => total + charge.amount_cents, 0),
      missing,
      blocked: !have.has('pod'),
      alreadyInvoiced: (invoiced.data ?? []).length > 0,
    },
  };
}
