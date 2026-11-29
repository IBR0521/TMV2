import { randomUUID } from 'node:crypto';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { buildPacket, type Attachment, type PacketInvoice } from '../packet/build';
import { BUCKET } from './documents';

/**
 * Building the packet for an invoice and putting it where it can be fetched.
 *
 * The drawing is src/server/packet/build.ts, which takes bytes and knows
 * nothing about the database. This is the half that fetches: the invoice, the
 * documents on the loads it covers, and the carrier's own name for the top of
 * the page.
 *
 * It runs with the signed-in user's session, so RLS decides which documents
 * can go into it — a packet can only ever contain a carrier's own paperwork.
 */
const WANTED: readonly { kind: 'rate_con' | 'bol' | 'pod'; label: string }[] = [
  { kind: 'rate_con', label: 'Rate con' },
  { kind: 'bol', label: 'BOL' },
  { kind: 'pod', label: 'POD' },
];

export type BuiltPacket = {
  fileId: string;
  contents: string[];
  unreadable: string[];
  missing: string[];
};

export async function buildPacketFor(ctx: Ctx, invoiceId: string): Promise<BuiltPacket> {
  const { data: invoice, error } = await ctx.db
    .from('invoices')
    .select('id, invoice_number, issued_on, due_on, customer_id, subtotal_cents, tax_cents, total_cents, notes')
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .maybeSingle();

  if (error) fail(error, 'That invoice could not be read.');
  if (invoice === null) throw new ActionError('That invoice is no longer there.');

  const [lines, company, customer] = await Promise.all([
    ctx.db
      .from('invoice_lines')
      .select('description, amount_cents, load_id, seq, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .eq('invoice_id', invoiceId)
      .order('seq', { ascending: true }),
    ctx.db
      .from('companies')
      .select('name, address, mc_number')
      .eq('id', ctx.companyId)
      .single(),
    invoice.customer_id === null
      ? Promise.resolve({ data: null, error: null })
      : ctx.db
          .from('customers')
          .select('name')
          .eq('company_id', ctx.companyId)
          .eq('id', invoice.customer_id)
          .maybeSingle(),
  ]);

  if (lines.error) fail(lines.error, 'The invoice lines could not be read.');
  if (company.error) fail(company.error, 'The carrier could not be read.');

  const loadIds = [...new Set(lines.data.map((line) => line.load_id).filter((id): id is string => id !== null))];

  const documents =
    loadIds.length === 0
      ? { data: [], error: null }
      : await ctx.db
          .from('documents')
          .select('kind, file_id, extraction_status, created_at')
          .eq('company_id', ctx.companyId)
          .in('load_id', loadIds)
          .in('kind', ['rate_con', 'bol', 'pod'])
          .order('created_at', { ascending: true });

  if (documents.error) fail(documents.error, 'The documents could not be read.');

  const attachments: Attachment[] = [];
  const missing: string[] = [];

  for (const wanted of WANTED) {
    // The newest readable one of each kind: a retaken POD replaces the blurred
    // one in the packet rather than going in beside it.
    const found = documents.data
      .filter((document) => document.kind === wanted.kind && document.extraction_status !== 'failed')
      .at(-1);

    if (found === undefined) {
      missing.push(wanted.label);
      continue;
    }

    const bytes = await bytesOf(ctx, found.file_id);
    if (bytes === null) {
      missing.push(wanted.label);
      continue;
    }

    attachments.push({ label: wanted.label, bytes });
  }

  const forPdf: PacketInvoice = {
    invoiceNumber: invoice.invoice_number,
    issuedOn: invoice.issued_on,
    dueOn: invoice.due_on,
    carrierName: company.data.name,
    carrierAddress: company.data.address,
    carrierMcNumber: company.data.mc_number,
    billTo: customer.data?.name ?? 'Customer',
    lines: lines.data.map((line) => ({
      description: line.description,
      amountCents: line.amount_cents,
    })),
    subtotalCents: invoice.subtotal_cents,
    taxCents: invoice.tax_cents,
    totalCents: invoice.total_cents,
    loadNumbers: [
      ...new Set(
        lines.data
          .map((line) => line.loads?.load_number)
          .filter((number): number is string => number != null),
      ),
    ].sort(),
    notes: invoice.notes,
  };

  const packet = await buildPacket(forPdf, attachments);

  const path = `${ctx.companyId}/packets/${invoice.invoice_number}-${randomUUID().slice(0, 8)}.pdf`;

  const uploaded = await ctx.db.storage
    .from(BUCKET)
    .upload(path, packet.bytes as unknown as ArrayBuffer, { contentType: 'application/pdf' });

  if (uploaded.error) throw new ActionError('The packet could not be stored.');

  const { data: file, error: fileError } = await ctx.db
    .from('files')
    .insert({
      company_id: ctx.companyId,
      storage_path: path,
      mime: 'application/pdf',
      size_bytes: packet.bytes.byteLength,
      uploaded_by: ctx.userId,
    })
    .select('id')
    .single();

  if (fileError) fail(fileError, 'The packet could not be recorded.');

  const { error: stamped } = await ctx.db
    .from('invoices')
    .update({
      packet_file_id: file.id,
      packet_built_at: new Date().toISOString(),
      packet_contents: packet.contents,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId);

  if (stamped) fail(stamped, 'The packet could not be recorded.');

  return {
    fileId: file.id,
    contents: packet.contents,
    unreadable: packet.unreadable,
    missing,
  };
}

async function bytesOf(ctx: Ctx, fileId: string): Promise<Uint8Array | null> {
  const { data: file } = await ctx.db
    .from('files')
    .select('storage_path')
    .eq('company_id', ctx.companyId)
    .eq('id', fileId)
    .maybeSingle();

  if (file === null) return null;

  const download = await ctx.db.storage.from(BUCKET).download(file.storage_path);
  if (download.error || download.data === null) return null;

  return new Uint8Array(await download.data.arrayBuffer());
}

/** The packet's bytes, for sending or for downloading. */
export async function packetBytes(ctx: Ctx, invoiceId: string): Promise<Uint8Array | null> {
  const { data: invoice } = await ctx.db
    .from('invoices')
    .select('packet_file_id')
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .maybeSingle();

  if (invoice?.packet_file_id == null) return null;
  return bytesOf(ctx, invoice.packet_file_id);
}

/**
 * A link to the packet, good for a few minutes.
 *
 * Signed through the caller's own client, so the storage policy decides
 * whether there is anything to sign.
 */
export async function packetUrl(ctx: Ctx, invoiceId: string): Promise<string> {
  const { data: invoice } = await ctx.db
    .from('invoices')
    .select('packet_file_id')
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .maybeSingle();

  if (invoice?.packet_file_id == null) throw new ActionError('That invoice has no packet yet.');

  const { data: file } = await ctx.db
    .from('files')
    .select('storage_path')
    .eq('company_id', ctx.companyId)
    .eq('id', invoice.packet_file_id)
    .maybeSingle();

  if (file === null) throw new ActionError('That packet is no longer there.');

  const signed = await ctx.db.storage.from(BUCKET).createSignedUrl(file.storage_path, 300);
  if (signed.error || signed.data === null) throw new ActionError('That packet could not be opened.');

  return signed.data.signedUrl;
}
