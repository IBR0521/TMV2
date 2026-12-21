import { randomUUID } from 'node:crypto';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { formatPhone } from '@/domain/fleet';
import { paperUsable } from '@/domain/paperwork';
import { buildPacket, type Attachment, type PacketInvoice, type PacketLoad } from '../packet/build';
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

/** "Dec 21, 2026", in the dock's own time zone. */
function dayAt(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone,
  }).format(new Date(iso));
}

export async function buildPacketFor(ctx: Ctx, invoiceId: string): Promise<BuiltPacket> {
  const { data: invoice, error } = await ctx.db
    .from('invoices')
    .select('id, status, invoice_number, issued_on, due_on, customer_id, factoring_company_id, subtotal_cents, tax_cents, total_cents, notes')
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId)
    .maybeSingle();

  if (error) fail(error, 'That invoice could not be read.');
  if (invoice === null) throw new ActionError('That invoice is no longer there.');
  if (invoice.status === 'void') throw new ActionError('That invoice is void.');

  const [lines, company, customer, factor] = await Promise.all([
    ctx.db
      .from('invoice_lines')
      .select('description, amount_cents, load_id, seq, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .eq('invoice_id', invoiceId)
      .order('seq', { ascending: true }),
    ctx.db
      .from('companies')
      .select('name, address, phone, billing_email, mc_number, dot_number, default_payment_terms_days, tax_name')
      .eq('id', ctx.companyId)
      .single(),
    invoice.customer_id === null
      ? Promise.resolve({ data: null, error: null })
      : ctx.db
          .from('customers')
          .select('name, address, mc_number, billing_email, payment_terms_days')
          .eq('company_id', ctx.companyId)
          .eq('id', invoice.customer_id)
          .maybeSingle(),
    invoice.factoring_company_id === null
      ? Promise.resolve({ data: null, error: null })
      : ctx.db
          .from('factoring_companies')
          .select('name')
          .eq('company_id', ctx.companyId)
          .eq('id', invoice.factoring_company_id)
          .maybeSingle(),
  ]);

  if (lines.error) fail(lines.error, 'The invoice lines could not be read.');
  if (company.error) fail(company.error, 'The carrier could not be read.');

  const loadIds = [...new Set(lines.data.map((line) => line.load_id).filter((id): id is string => id !== null))];

  const [documents, loads, stops] =
    loadIds.length === 0
      ? [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }]
      : await Promise.all([
          ctx.db
            .from('documents')
            .select('kind, file_id, extraction_status, retake, created_at')
            .eq('company_id', ctx.companyId)
            .in('load_id', loadIds)
            .in('kind', ['rate_con', 'bol', 'pod'])
            .order('created_at', { ascending: true }),
          ctx.db
            .from('loads')
            .select('id, load_number, broker_ref, total_miles, drivers(name), trucks(unit_number), trailers(unit_number)')
            .eq('company_id', ctx.companyId)
            .in('id', loadIds),
          ctx.db
            .from('load_stops')
            .select('load_id, seq, type, appt_start, timezone, arrived_at, departed_at, reference, facilities(name, address)')
            .eq('company_id', ctx.companyId)
            .in('load_id', loadIds)
            .order('seq', { ascending: true }),
        ]);

  if (documents.error) fail(documents.error, 'The documents could not be read.');
  if (loads.error) fail(loads.error, 'The loads could not be read.');
  if (stops.error) fail(stops.error, 'The stops could not be read.');

  const attachments: Attachment[] = [];
  const missing: string[] = [];

  for (const wanted of WANTED) {
    // The newest usable one of each kind: a retaken POD replaces the blurred
    // one in the packet rather than going in beside it.
    const found = documents.data
      .filter(
        (document) =>
          document.kind === wanted.kind
          && paperUsable({
            kind: document.kind,
            extractionStatus: document.extraction_status,
            retake: document.retake,
          }),
      )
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

  // In the order the invoice's lines first mention them.
  const packetLoads: PacketLoad[] = loadIds.flatMap((loadId) => {
    const load = loads.data.find((row) => row.id === loadId);
    if (load === undefined) return [];
    return [
      {
        loadNumber: load.load_number,
        customerRef: load.broker_ref,
        driver: load.drivers?.name ?? null,
        truck: load.trucks?.unit_number ?? null,
        trailer: load.trailers?.unit_number ?? null,
        loadedMiles: load.total_miles,
        stops: stops.data
          .filter((stop) => stop.load_id === loadId)
          .map((stop) => {
            // What happened, when it has: a pickup is dated by when the truck
            // left with the freight, a delivery by when it got there. Until
            // then, the appointment.
            const done = stop.type === 'pickup' ? (stop.departed_at ?? stop.arrived_at) : stop.arrived_at;
            return {
              type: stop.type,
              name: stop.facilities?.name ?? 'Not decided yet',
              address: stop.facilities?.address ?? null,
              when:
                done !== null
                  ? dayAt(done, stop.timezone)
                  : stop.appt_start !== null
                    ? `Appt ${dayAt(stop.appt_start, stop.timezone)}`
                    : null,
              reference: stop.reference,
            };
          }),
      },
    ];
  });

  const forPdf: PacketInvoice = {
    invoiceNumber: invoice.invoice_number,
    issuedOn: invoice.issued_on,
    dueOn: invoice.due_on,
    termsDays: customer.data?.payment_terms_days ?? company.data.default_payment_terms_days,
    carrier: {
      name: company.data.name,
      address: company.data.address,
      phone: company.data.phone === null ? null : formatPhone(company.data.phone),
      email: company.data.billing_email,
      mcNumber: company.data.mc_number,
      dotNumber: company.data.dot_number,
    },
    billTo: {
      name: customer.data?.name ?? 'Customer',
      address: customer.data?.address ?? null,
      mcNumber: customer.data?.mc_number ?? null,
      email: customer.data?.billing_email ?? null,
    },
    remitTo:
      factor.data === null
        ? { name: company.data.name, address: company.data.address, factored: false }
        : { name: factor.data.name, address: null, factored: true },
    loads: packetLoads,
    lines: lines.data.map((line) => ({
      description: line.description,
      amountCents: line.amount_cents,
      loadNumber: line.loads?.load_number ?? null,
    })),
    subtotalCents: invoice.subtotal_cents,
    taxCents: invoice.tax_cents,
    taxName: company.data.tax_name,
    totalCents: invoice.total_cents,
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
