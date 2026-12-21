import {
  agingBucket,
  balanceCents,
  isOverdue,
  resolveTaxes,
  statusAfterPayment,
  type AgingBucket,
  type InvoiceStatus,
} from '@/domain/invoice';
import { chargeKindLabel, type ChargeKind } from '@/domain/load';
import { paperworkBlock, type HeldPaper } from '@/domain/paperwork';
import { payRecord, type PayRecord, type SettledInvoice } from '@/domain/pay-speed';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { emailSender } from '../email';
import * as audit from './audit';
import { getInvoicingSettings } from './invoicing-settings';
import { buildPacketFor, packetBytes } from './packet';

/**
 * Invoices, and the money that comes back against them.
 *
 * Two things are deliberately not stored and always worked out: what is left
 * on an invoice, which comes from the allocations against it, and whether it
 * is overdue, which comes from the due date and today. A status column that
 * disagrees with the payments table is a carrier chasing money they already
 * have (CLAUDE.md rule 3).
 */
export type InvoiceRow = {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string | null;
  status: InvoiceStatus;
  issuedOn: string;
  dueOn: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  overdue: boolean;
  aging: AgingBucket;
  blockedReason: string | null;
  loadNumbers: string[];
};

const INVOICE_COLUMNS =
  'id, invoice_number, customer_id, status, issued_on, due_on, subtotal_cents, tax_cents, total_cents, sent_at, voided_at, void_reason, notes';

async function paidByInvoice(ctx: Ctx, invoiceIds: string[]): Promise<Map<string, number>> {
  if (invoiceIds.length === 0) return new Map();

  // Voided payments do not count towards anything: the money was never there.
  const { data, error } = await ctx.db
    .from('payment_allocations')
    .select('invoice_id, amount_cents, payments!inner(voided_at)')
    .eq('company_id', ctx.companyId)
    .in('invoice_id', invoiceIds)
    .is('payments.voided_at', null);

  if (error) fail(error, 'The payments could not be read.');

  const paid = new Map<string, number>();
  for (const row of data) {
    paid.set(row.invoice_id, (paid.get(row.invoice_id) ?? 0) + row.amount_cents);
  }
  return paid;
}

/**
 * Why each draft cannot be sent yet, from the paperwork on its loads as it is
 * now.
 *
 * Worked out on every read rather than trusted from the column the worker
 * fills when it drafts: a POD that arrives after the draft — from the driver's
 * phone or the office's own upload — has to lift the block without anybody
 * touching the invoice. Only drafts: a sent invoice is past asking.
 */
async function draftBlocks(
  ctx: Ctx,
  loadsByDraft: Map<string, { loadId: string; loadNumber: string | null }[]>,
): Promise<Map<string, string | null>> {
  const blocks = new Map<string, string | null>();
  if (loadsByDraft.size === 0) return blocks;

  const loadIds = [...new Set([...loadsByDraft.values()].flat().map((load) => load.loadId))];

  const [company, documents] = await Promise.all([
    ctx.db.from('companies').select('invoice_requires').eq('id', ctx.companyId).single(),
    loadIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : ctx.db
          .from('documents')
          .select('load_id, kind, extraction_status, retake')
          .eq('company_id', ctx.companyId)
          .in('load_id', loadIds),
  ]);

  if (company.error) fail(company.error, 'The invoicing settings could not be read.');
  if (documents.error) fail(documents.error, 'The paperwork could not be read.');

  const required = company.data.invoice_requires ?? ['pod'];

  const papersByLoad = new Map<string, HeldPaper[]>();
  for (const document of documents.data) {
    if (document.load_id === null) continue;
    const held = papersByLoad.get(document.load_id) ?? [];
    held.push({
      kind: document.kind,
      extractionStatus: document.extraction_status,
      retake: document.retake,
    });
    papersByLoad.set(document.load_id, held);
  }

  for (const [invoiceId, loads] of loadsByDraft) {
    blocks.set(
      invoiceId,
      paperworkBlock(
        required,
        loads.map((load) => ({
          loadNumber: load.loadNumber,
          papers: papersByLoad.get(load.loadId) ?? [],
        })),
      ),
    );
  }

  return blocks;
}

export async function listInvoices(ctx: Ctx, today: string): Promise<InvoiceRow[]> {
  const { data, error } = await ctx.db
    .from('invoices')
    .select(INVOICE_COLUMNS)
    .eq('company_id', ctx.companyId)
    .order('issued_on', { ascending: false })
    .order('invoice_number', { ascending: false });

  if (error) fail(error, 'The invoices could not be read.');
  if (data.length === 0) return [];

  const ids = data.map((row) => row.id);

  const [customers, paid, lines] = await Promise.all([
    ctx.db.from('customers').select('id, name').eq('company_id', ctx.companyId),
    paidByInvoice(ctx, ids),
    ctx.db
      .from('invoice_lines')
      .select('invoice_id, load_id, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .in('invoice_id', ids),
  ]);

  if (customers.error) fail(customers.error, 'The customers could not be read.');
  if (lines.error) fail(lines.error, 'The invoice lines could not be read.');

  const nameById = new Map(customers.data.map((row) => [row.id, row.name] as const));

  const loadsByInvoice = new Map<string, Set<string>>();
  for (const line of lines.data) {
    const number = line.loads?.load_number;
    if (number == null) continue;
    const held = loadsByInvoice.get(line.invoice_id) ?? new Set<string>();
    held.add(number);
    loadsByInvoice.set(line.invoice_id, held);
  }

  const drafts = new Set(data.filter((row) => row.status === 'draft').map((row) => row.id));
  const loadsByDraft = new Map<string, { loadId: string; loadNumber: string | null }[]>();
  for (const id of drafts) loadsByDraft.set(id, []);
  for (const line of lines.data) {
    if (line.load_id === null || !drafts.has(line.invoice_id)) continue;
    const held = loadsByDraft.get(line.invoice_id) ?? [];
    if (!held.some((load) => load.loadId === line.load_id)) {
      held.push({ loadId: line.load_id, loadNumber: line.loads?.load_number ?? null });
    }
    loadsByDraft.set(line.invoice_id, held);
  }

  const blocks = await draftBlocks(ctx, loadsByDraft);

  return data.map((row) => {
    const paidCents = paid.get(row.id) ?? 0;

    return {
      id: row.id,
      invoiceNumber: row.invoice_number,
      customerId: row.customer_id,
      customerName: row.customer_id === null ? null : (nameById.get(row.customer_id) ?? null),
      status: row.status,
      issuedOn: row.issued_on,
      dueOn: row.due_on,
      totalCents: row.total_cents,
      paidCents,
      balanceCents: balanceCents(row.total_cents, paidCents),
      overdue: isOverdue(row.due_on, today, row.status),
      aging: agingBucket(row.due_on, today),
      blockedReason: row.status === 'draft' ? (blocks.get(row.id) ?? null) : null,
      loadNumbers: [...(loadsByInvoice.get(row.id) ?? [])].sort(),
    };
  });
}

export type InvoiceLineRow = {
  id: string;
  kind: ChargeKind;
  description: string;
  amountCents: number;
  loadNumber: string | null;
};

export type PaymentAgainst = {
  id: string;
  receivedOn: string;
  reference: string | null;
  amountCents: number;
};

export type InvoiceDetail = {
  invoice: InvoiceRow;
  subtotalCents: number;
  taxCents: number;
  notes: string | null;
  voidReason: string | null;
  lines: InvoiceLineRow[];
  payments: PaymentAgainst[];
  /** What the packet is made of, in order, or null if it has not been built. */
  packetContents: string[] | null;
  hasPacket: boolean;
  sentTo: string | null;
  /** resend, stand-in, or by hand. */
  sentBy: string | null;
  /** True once it has gone to a factoring company. */
  factored: boolean;
  /** True when this customer takes invoices through their own portal. */
  throughPortal: boolean;
};

export async function getInvoice(
  ctx: Ctx,
  invoiceId: string,
  today: string,
): Promise<InvoiceDetail | null> {
  const invoices = await listInvoices(ctx, today);
  const invoice = invoices.find((row) => row.id === invoiceId);
  if (invoice === undefined) return null;

  const [raw, lines, allocations, customer] = await Promise.all([
    ctx.db
      .from('invoices')
      .select('subtotal_cents, tax_cents, notes, void_reason, packet_contents, packet_file_id, sent_to, sent_by, factoring_company_id')
      .eq('company_id', ctx.companyId)
      .eq('id', invoiceId)
      .single(),
    ctx.db
      .from('invoice_lines')
      .select('id, kind, description, amount_cents, seq, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .eq('invoice_id', invoiceId)
      .order('seq', { ascending: true }),
    ctx.db
      .from('payment_allocations')
      .select('amount_cents, payments!inner(id, received_on, reference, voided_at)')
      .eq('company_id', ctx.companyId)
      .eq('invoice_id', invoiceId)
      .is('payments.voided_at', null),
    invoice.customerId === null
      ? Promise.resolve({ data: null, error: null })
      : ctx.db
          .from('customers')
          .select('send_mode')
          .eq('company_id', ctx.companyId)
          .eq('id', invoice.customerId)
          .maybeSingle(),
  ]);

  if (raw.error) fail(raw.error, 'That invoice could not be read.');
  if (lines.error) fail(lines.error, 'The invoice lines could not be read.');
  if (allocations.error) fail(allocations.error, 'The payments could not be read.');

  return {
    invoice,
    subtotalCents: raw.data.subtotal_cents,
    taxCents: raw.data.tax_cents,
    notes: raw.data.notes,
    voidReason: raw.data.void_reason,
    lines: lines.data.map((line) => ({
      id: line.id,
      kind: line.kind,
      description: line.description,
      amountCents: line.amount_cents,
      loadNumber: line.loads?.load_number ?? null,
    })),
    payments: allocations.data.map((row) => ({
      id: row.payments.id,
      receivedOn: row.payments.received_on,
      reference: row.payments.reference,
      amountCents: row.amount_cents,
    })),
    packetContents: Array.isArray(raw.data.packet_contents)
      ? (raw.data.packet_contents as string[])
      : null,
    hasPacket: raw.data.packet_file_id !== null,
    sentTo: raw.data.sent_to,
    sentBy: raw.data.sent_by,
    factored: raw.data.factoring_company_id !== null,
    throughPortal: customer.data?.send_mode === 'own_portal',
  };
}

/**
 * Draft an invoice for a delivered load.
 *
 * The work is one database function so the number, the invoice and its lines
 * are one transaction; this only reports what it did.
 */
export async function invoiceLoad(ctx: Ctx, loadId: string): Promise<string> {
  const { data, error } = await ctx.db.rpc('create_invoice_for_load', { p_load_id: loadId });

  if (error) {
    // The function's own refusals are written for the office to read.
    throw new ActionError(error.message || 'That load could not be invoiced.');
  }
  if (typeof data !== 'string') throw new ActionError('That load could not be invoiced.');

  await applyTaxes(ctx, data);

  await audit.record(ctx, {
    action: 'invoice.created',
    subjectType: 'invoice',
    subjectId: data,
    after: { loadId },
  });

  return data;
}

/**
 * Put the carrier's tax on a freshly drafted invoice.
 *
 * The database function makes the invoice and its lines; the tax is worked
 * out here, because src/domain/invoice.ts is the one place that knows how to
 * back a tax-inclusive rate out of a figure, and having that arithmetic in
 * SQL as well would be two of it that can disagree.
 *
 * Most carriers have no tax at all, in which case this writes what is already
 * there.
 */
export async function applyTaxes(ctx: Ctx, invoiceId: string): Promise<void> {
  const settings = await getInvoicingSettings(ctx);
  if (!settings.tax.enabled) return;

  const { data: invoice, error } = await ctx.db
    .from('invoices')
    .select('subtotal_cents, customer_id')
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .single();

  if (error) fail(error, 'That invoice could not be read.');

  const taxes = resolveTaxes({
    amountCents: invoice.subtotal_cents,
    rules: [],
    defaults: settings.tax,
    where: { customerId: invoice.customer_id },
  });

  const { error: stamped } = await ctx.db
    .from('invoices')
    .update({
      subtotal_cents: taxes.subtotalCents,
      tax_cents: taxes.taxCents,
      total_cents: taxes.totalCents,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId);

  if (stamped) fail(stamped, 'The tax could not be worked out.');
}

/**
 * Keep a draft invoice in step with its load's charges.
 *
 * A lumper paid at the dock, a detention figure somebody finally got out of
 * the broker, a rate corrected after the fact: all of them are charges on a
 * load that may already be sitting on a draft invoice. Without this the
 * invoice shows what the charges were when it was drafted, and the carrier
 * sends a figure they have since changed.
 *
 * Only a draft. A sent invoice is a document the customer holds, and changing
 * it quietly is the thing invoices exist not to do — that one is corrected by
 * voiding it or billing the difference, on purpose.
 */
export async function refreshDraftInvoiceFor(ctx: Ctx, loadId: string): Promise<string | null> {
  const { data: lines, error } = await ctx.db
    .from('invoice_lines')
    .select('invoice_id, invoices!inner(id, status)')
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId)
    .eq('invoices.status', 'draft')
    .limit(1);

  if (error) fail(error, 'That load\'s invoice could not be read.');

  const invoiceId = lines?.[0]?.invoice_id ?? null;
  if (invoiceId === null) return null;

  const { data: charges, error: chargeError } = await ctx.db
    .from('load_charges')
    .select('id, kind, description, amount_cents')
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId)
    .eq('bill_customer', true)
    .order('created_at');

  if (chargeError) fail(chargeError, 'That load\'s charges could not be read.');

  // The load's lines are replaced rather than patched: a charge may have been
  // removed as well as changed, and one query that matches the charges exactly
  // cannot drift from them.
  const { error: cleared } = await ctx.db
    .from('invoice_lines')
    .delete()
    .eq('company_id', ctx.companyId)
    .eq('invoice_id', invoiceId)
    .eq('load_id', loadId);

  if (cleared) fail(cleared, 'That invoice could not be updated.');

  if (charges.length > 0) {
    const { error: written } = await ctx.db.from('invoice_lines').insert(
      charges.map((charge, index) => ({
        company_id: ctx.companyId,
        invoice_id: invoiceId,
        load_id: loadId,
        load_charge_id: charge.id,
        kind: charge.kind,
        description:
          charge.description !== null && charge.description.trim() !== ''
            ? charge.description
            : chargeKindLabel(charge.kind),
        amount_cents: charge.amount_cents,
        seq: index + 1,
      })),
    );

    if (written) fail(written, 'That invoice could not be updated.');
  }

  const { data: all, error: totalError } = await ctx.db
    .from('invoice_lines')
    .select('amount_cents')
    .eq('company_id', ctx.companyId)
    .eq('invoice_id', invoiceId);

  if (totalError) fail(totalError, 'That invoice could not be totalled.');

  const subtotal = all.reduce((total, line) => total + line.amount_cents, 0);

  const { error: stamped } = await ctx.db
    .from('invoices')
    .update({ subtotal_cents: subtotal, tax_cents: 0, total_cents: subtotal })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId);

  if (stamped) fail(stamped, 'That invoice could not be totalled.');

  await applyTaxes(ctx, invoiceId);

  return invoiceId;
}

/**
 * How a customer actually pays (docs/build-plan.md, phase 5 step 7).
 *
 * Worked out from their invoices every time, never stored: a column saying
 * "pays slowly" is somebody else's opinion from a year ago, and the only
 * thing a dispatcher wants to know at booking time is what this broker has
 * been doing lately.
 *
 * `termsDays` is what that customer agreed to, so a broker on net 45 is not
 * judged against somebody else's net 15.
 */
export async function payRecordFor(
  ctx: Ctx,
  customerId: string,
  today: string,
  termsDays: number,
): Promise<PayRecord> {
  const { data, error } = await ctx.db
    .from('invoices')
    .select('id, issued_on, due_on, total_cents, status')
    .eq('company_id', ctx.companyId)
    .eq('customer_id', customerId)
    .neq('status', 'void')
    .order('issued_on', { ascending: false })
    // A year of invoices: older than that is a different accounts payable
    // department.
    .limit(40);

  if (error) fail(error, 'That customer’s invoices could not be read.');
  if (data.length === 0) return payRecord([], today, termsDays);

  const ids = data.map((row) => row.id);

  const [paid, { data: allocations, error: allocationError }] = await Promise.all([
    paidByInvoice(ctx, ids),
    // When the money arrived, which is the whole point: the last payment that
    // cleared an invoice is the day they paid it.
    ctx.db
      .from('payment_allocations')
      .select('invoice_id, payments!inner(received_on, voided_at)')
      .eq('company_id', ctx.companyId)
      .in('invoice_id', ids)
      .is('payments.voided_at', null),
  ]);

  if (allocationError) fail(allocationError, 'The payments could not be read.');

  const lastPayment = new Map<string, string>();
  for (const row of allocations) {
    const when = row.payments.received_on;
    const held = lastPayment.get(row.invoice_id);
    if (held === undefined || when > held) lastPayment.set(row.invoice_id, when);
  }

  return payRecord(
    data.map((row) => ({
      issuedOn: row.issued_on,
      paidOn: lastPayment.get(row.id) ?? null,
      dueOn: row.due_on,
      owedCents: balanceCents(row.total_cents, paid.get(row.id) ?? 0),
    })),
    today,
    termsDays,
  );
}

/**
 * The same, for every customer at once, so the Customers list can show it
 * without one query per row.
 */
export async function payRecordsFor(
  ctx: Ctx,
  today: string,
  termsByCustomer: ReadonlyMap<string, number>,
): Promise<Map<string, PayRecord>> {
  const { data, error } = await ctx.db
    .from('invoices')
    .select('id, customer_id, issued_on, due_on, total_cents')
    .eq('company_id', ctx.companyId)
    .neq('status', 'void')
    .not('customer_id', 'is', null)
    .order('issued_on', { ascending: false })
    .limit(2_000);

  if (error) fail(error, 'The invoices could not be read.');

  const records = new Map<string, PayRecord>();
  if (data.length === 0) return records;

  const ids = data.map((row) => row.id);

  const [paid, { data: allocations, error: allocationError }] = await Promise.all([
    paidByInvoice(ctx, ids),
    ctx.db
      .from('payment_allocations')
      .select('invoice_id, payments!inner(received_on, voided_at)')
      .eq('company_id', ctx.companyId)
      .in('invoice_id', ids)
      .is('payments.voided_at', null),
  ]);

  if (allocationError) fail(allocationError, 'The payments could not be read.');

  const lastPayment = new Map<string, string>();
  for (const row of allocations) {
    const when = row.payments.received_on;
    const held = lastPayment.get(row.invoice_id);
    if (held === undefined || when > held) lastPayment.set(row.invoice_id, when);
  }

  const byCustomer = new Map<string, SettledInvoice[]>();
  for (const row of data) {
    const customerId = row.customer_id;
    if (customerId === null) continue;

    const held = byCustomer.get(customerId) ?? [];
    held.push({
      issuedOn: row.issued_on,
      paidOn: lastPayment.get(row.id) ?? null,
      dueOn: row.due_on,
      owedCents: balanceCents(row.total_cents, paid.get(row.id) ?? 0),
    });
    byCustomer.set(customerId, held);
  }

  for (const [customerId, invoices] of byCustomer) {
    records.set(customerId, payRecord(invoices, today, termsByCustomer.get(customerId) ?? 30));
  }

  return records;
}

export type SendResult = {
  /** Where it went, or null when the carrier sends this customer by hand. */
  sentTo: string | null;
  /** What sent it: resend, stand-in, or by hand. */
  by: string;
  contents: string[];
};

/**
 * Sending an invoice: the packet, the email, and the clock.
 *
 * The packet is built here rather than reused, because this is the moment it
 * matters — a POD that was retaken yesterday should be the one the broker
 * gets, not the blurred one that was in the packet when the invoice drafted.
 *
 * The due date is set now and not at drafting. Terms run from when the
 * customer was asked, which is today; an invoice that sat in draft for a week
 * has not been late for a week.
 *
 * A customer on their own portal is not emailed. The packet is built and the
 * invoice is marked sent, and the office downloads it and puts it wherever
 * that broker insists it goes.
 */
export async function sendInvoice(ctx: Ctx, invoiceId: string, today: string): Promise<SendResult> {
  const detail = await getInvoice(ctx, invoiceId, today);
  if (detail === null) throw new ActionError('That invoice is no longer there.');

  if (detail.invoice.status !== 'draft') {
    throw new ActionError('That invoice has already been sent.');
  }
  if (detail.invoice.blockedReason !== null) {
    throw new ActionError(detail.invoice.blockedReason);
  }
  if (detail.lines.length === 0) {
    throw new ActionError('An invoice with no lines cannot be sent.');
  }

  const customer =
    detail.invoice.customerId === null
      ? null
      : (
          await ctx.db
            .from('customers')
            .select('name, billing_email, send_mode, payment_terms_days')
            .eq('company_id', ctx.companyId)
            .eq('id', detail.invoice.customerId)
            .maybeSingle()
        ).data;

  // The due date is set before the packet is drawn, because the packet
  // prints it: building first printed the date from drafting, which is wrong
  // for any draft that waited. The customer's own terms, else the carrier's
  // default from Settings → Invoicing — not a flat thirty days.
  const settings = await getInvoicingSettings(ctx);
  const terms = customer?.payment_terms_days ?? settings.defaultTermsDays;
  const due = new Date(`${today}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + terms);
  const dueOn = due.toISOString().slice(0, 10);

  const { error: dueError } = await ctx.db
    .from('invoices')
    .update({ due_on: dueOn })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .eq('status', 'draft');

  if (dueError) fail(dueError, 'That invoice could not be sent.');

  const packet = await buildPacketFor(ctx, invoiceId);

  const byHand = customer?.send_mode === 'own_portal' || !customer?.billing_email;

  let sentTo: string | null = null;
  let by = 'by hand';

  if (!byHand) {
    const bytes = await packetBytes(ctx, invoiceId);
    if (bytes === null) throw new ActionError('The packet could not be read back.');

    const sender = emailSender();
    const sent = await sender.send({
      to: customer.billing_email as string,
      subject: `Invoice ${detail.invoice.invoiceNumber}`,
      body: [
        `Invoice ${detail.invoice.invoiceNumber} is attached.`,
        detail.invoice.loadNumbers.length === 0
          ? null
          : `${detail.invoice.loadNumbers.length === 1 ? 'Load' : 'Loads'} ${detail.invoice.loadNumbers.join(', ')}.`,
        `Due ${dueOn}.`,
      ]
        .filter((part) => part !== null)
        .join(' '),
      attachments: [
        { filename: `invoice-${detail.invoice.invoiceNumber}.pdf`, bytes },
      ],
    });

    if (!sent.ok) throw new ActionError(sent.because);

    sentTo = customer.billing_email;
    by = sent.by;
  }

  const { error } = await ctx.db
    .from('invoices')
    .update({
      status: 'sent',
      sent_at: new Date().toISOString(),
      sent_to: sentTo,
      sent_by: by,
      due_on: dueOn,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .eq('status', 'draft');

  if (error) fail(error, 'That invoice could not be sent.');

  await audit.record(ctx, {
    action: 'invoice.sent',
    subjectType: 'invoice',
    subjectId: invoiceId,
    before: { status: 'draft' },
    after: {
      status: 'sent',
      totalCents: detail.invoice.totalCents,
      sentTo,
      by,
      packet: packet.contents,
    },
  });

  return { sentTo, by, contents: packet.contents };
}

/** Voided, never deleted (rule 2). */
export async function voidInvoice(ctx: Ctx, invoiceId: string, reason: string): Promise<void> {
  const { data, error } = await ctx.db
    .from('invoices')
    .update({ status: 'void', voided_at: new Date().toISOString(), void_reason: reason })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .neq('status', 'void')
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That invoice could not be voided.');
  if (data === null) throw new ActionError('That invoice is already void.');

  await audit.record(ctx, {
    action: 'invoice.voided',
    subjectType: 'invoice',
    subjectId: invoiceId,
    after: { reason },
  });
}

// ---------------------------------------------------------------------------
// Money in
// ---------------------------------------------------------------------------
export type PaymentRow = {
  id: string;
  customerId: string | null;
  customerName: string | null;
  amountCents: number;
  allocatedCents: number;
  receivedOn: string;
  method: string;
  reference: string | null;
  voided: boolean;
  invoiceNumbers: string[];
};

export async function listPayments(ctx: Ctx): Promise<PaymentRow[]> {
  const [payments, customers] = await Promise.all([
    ctx.db
      .from('payments')
      .select('id, customer_id, amount_cents, received_on, method, reference, voided_at')
      .eq('company_id', ctx.companyId)
      .order('received_on', { ascending: false }),
    ctx.db.from('customers').select('id, name').eq('company_id', ctx.companyId),
  ]);

  if (payments.error) fail(payments.error, 'The payments could not be read.');
  if (customers.error) fail(customers.error, 'The customers could not be read.');
  if (payments.data.length === 0) return [];

  const { data: allocations, error } = await ctx.db
    .from('payment_allocations')
    .select('payment_id, amount_cents, invoices(invoice_number)')
    .eq('company_id', ctx.companyId)
    .in('payment_id', payments.data.map((row) => row.id));

  if (error) fail(error, 'The payments could not be read.');

  const nameById = new Map(customers.data.map((row) => [row.id, row.name] as const));

  return payments.data.map((payment) => {
    const mine = allocations.filter((row) => row.payment_id === payment.id);

    return {
      id: payment.id,
      customerId: payment.customer_id,
      customerName:
        payment.customer_id === null ? null : (nameById.get(payment.customer_id) ?? null),
      amountCents: payment.amount_cents,
      allocatedCents: mine.reduce((total, row) => total + row.amount_cents, 0),
      receivedOn: payment.received_on,
      method: payment.method,
      reference: payment.reference,
      voided: payment.voided_at !== null,
      invoiceNumbers: mine
        .map((row) => row.invoices?.invoice_number)
        .filter((number): number is string => number != null)
        .sort(),
    };
  });
}

export type PaymentInput = {
  customerId: string | null;
  amountCents: number;
  receivedOn: string;
  method: 'check' | 'ach' | 'wire' | 'card' | 'cash' | 'factoring' | 'other';
  reference: string | null;
  notes: string | null;
  /** What this cheque covers, invoice by invoice. */
  allocations: { invoiceId: string; amountCents: number }[];
};

/**
 * One cheque, recorded once and split across what it covers.
 *
 * The split is checked against the cheque and against each invoice's balance
 * before anything is written: a payment that claims to cover more than it is
 * worth, or more than an invoice is owed, is somebody having mistyped, and
 * finding out afterwards means unpicking a reconciliation.
 */
export async function recordPayment(ctx: Ctx, input: PaymentInput, today: string): Promise<string> {
  const split = input.allocations.filter((entry) => entry.amountCents > 0);
  const splitCents = split.reduce((total, entry) => total + entry.amountCents, 0);

  if (splitCents > input.amountCents) {
    throw new ActionError('That splits more than the payment is worth.');
  }

  if (split.length > 0) {
    const invoices = await listInvoices(ctx, today);

    for (const entry of split) {
      const invoice = invoices.find((row) => row.id === entry.invoiceId);
      if (invoice === undefined) throw new ActionError('One of those invoices is not there.');
      if (invoice.status === 'void') {
        throw new ActionError(`Invoice ${invoice.invoiceNumber} is void.`);
      }
      if (entry.amountCents > invoice.balanceCents) {
        throw new ActionError(
          `Invoice ${invoice.invoiceNumber} only has ${(invoice.balanceCents / 100).toFixed(2)} left on it.`,
        );
      }
    }
  }

  const { data: payment, error } = await ctx.db
    .from('payments')
    .insert({
      company_id: ctx.companyId,
      customer_id: input.customerId,
      amount_cents: input.amountCents,
      received_on: input.receivedOn,
      method: input.method,
      reference: input.reference,
      notes: input.notes,
    })
    .select('id')
    .single();

  if (error) fail(error, 'That payment could not be recorded.');

  if (split.length > 0) {
    const { error: splitError } = await ctx.db.from('payment_allocations').insert(
      split.map((entry) => ({
        company_id: ctx.companyId,
        payment_id: payment.id,
        invoice_id: entry.invoiceId,
        amount_cents: entry.amountCents,
      })),
    );

    if (splitError) {
      // Nothing half-recorded: the payment goes too.
      await ctx.db.from('payments').delete().eq('company_id', ctx.companyId).eq('id', payment.id);
      fail(splitError, 'That payment could not be split.');
    }

    await settleInvoices(ctx, split.map((entry) => entry.invoiceId), today);
  }

  await audit.record(ctx, {
    action: 'payment.recorded',
    subjectType: 'payment',
    subjectId: payment.id,
    after: { amountCents: input.amountCents, invoices: split.length },
  });

  return payment.id;
}

/** Move each invoice to where its payments say it is. */
async function settleInvoices(ctx: Ctx, invoiceIds: string[], today: string): Promise<void> {
  const invoices = await listInvoices(ctx, today);

  for (const id of new Set(invoiceIds)) {
    const invoice = invoices.find((row) => row.id === id);
    if (invoice === undefined) continue;

    const next = statusAfterPayment({
      status: invoice.status,
      totalCents: invoice.totalCents,
      allocatedCents: invoice.paidCents,
    });

    if (next === invoice.status) continue;

    const { error } = await ctx.db
      .from('invoices')
      .update({ status: next })
      .eq('company_id', ctx.companyId)
      .eq('id', id);

    if (error) fail(error, 'An invoice could not be updated.');
  }
}

export async function voidPayment(ctx: Ctx, paymentId: string, reason: string, today: string): Promise<void> {
  const { data, error } = await ctx.db
    .from('payments')
    .update({ voided_at: new Date().toISOString(), void_reason: reason })
    .eq('company_id', ctx.companyId)
    .eq('id', paymentId)
    .is('voided_at', null)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That payment could not be voided.');
  if (data === null) throw new ActionError('That payment is already void.');

  const { data: touched } = await ctx.db
    .from('payment_allocations')
    .select('invoice_id')
    .eq('company_id', ctx.companyId)
    .eq('payment_id', paymentId);

  await settleInvoices(ctx, (touched ?? []).map((row) => row.invoice_id), today);

  await audit.record(ctx, {
    action: 'payment.voided',
    subjectType: 'payment',
    subjectId: paymentId,
    after: { reason },
  });
}

/** The AR aging view: what is owed, by how late it is. */
export async function aging(ctx: Ctx, today: string): Promise<Record<AgingBucket, number>> {
  const invoices = await listInvoices(ctx, today);
  const totals: Record<AgingBucket, number> = {
    current: 0,
    '1-30': 0,
    '31-60': 0,
    '61-90': 0,
    '90+': 0,
  };

  for (const invoice of invoices) {
    if (invoice.status === 'void' || invoice.status === 'draft' || invoice.status === 'paid') {
      continue;
    }
    totals[invoice.aging] += invoice.balanceCents;
  }

  return totals;
}
