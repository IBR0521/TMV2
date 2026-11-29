import {
  factoringStatusLabel,
  ratesInWords,
  ratesLookWrong,
  splitAdvance,
  type FactoringStatus,
} from '@/domain/factoring';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { emailSender } from '../email';
import { ActionError } from '../errors';
import * as audit from './audit';
import { getInvoice } from './billing';
import { buildPacketFor, packetBytes } from './packet';

/**
 * The factor: who it is, what it pays, and what it is holding.
 *
 * The three figures on a submission are worked out when the invoice is sent
 * and then stored. A rate that changes next year must not quietly rewrite
 * what a carrier was paid last year — that is the number they reconciled
 * against a statement.
 */
export type Factor = {
  id: string;
  name: string;
  submissionEmail: string | null;
  advanceRateBp: number;
  feeRateBp: number;
  rates: string;
  problem: string | null;
  notes: string | null;
};

export async function listFactors(ctx: Ctx): Promise<Factor[]> {
  const { data, error } = await ctx.db
    .from('factoring_companies')
    .select('id, name, submission_email, advance_rate_bp, fee_rate_bp, notes')
    .eq('company_id', ctx.companyId)
    .is('archived_at', null)
    .order('name', { ascending: true });

  if (error) fail(error, 'The factoring companies could not be read.');

  return data.map((row) => ({
    id: row.id,
    name: row.name,
    submissionEmail: row.submission_email,
    advanceRateBp: row.advance_rate_bp,
    feeRateBp: row.fee_rate_bp,
    rates: ratesInWords({ advanceRateBp: row.advance_rate_bp, feeRateBp: row.fee_rate_bp }),
    problem: ratesLookWrong({
      advanceRateBp: row.advance_rate_bp,
      feeRateBp: row.fee_rate_bp,
    }),
    notes: row.notes,
  }));
}

export type FactorInput = {
  id?: string;
  name: string;
  submissionEmail: string | null;
  advanceRateBp: number;
  feeRateBp: number;
  notes: string | null;
};

export async function saveFactor(ctx: Ctx, input: FactorInput): Promise<string> {
  const row = {
    company_id: ctx.companyId,
    name: input.name,
    submission_email: input.submissionEmail,
    advance_rate_bp: input.advanceRateBp,
    fee_rate_bp: input.feeRateBp,
    notes: input.notes,
  };

  if (input.id === undefined) {
    const { data, error } = await ctx.db
      .from('factoring_companies')
      .insert(row)
      .select('id')
      .single();

    if (error) fail(error, 'That factoring company could not be saved.');

    await audit.record(ctx, {
      action: 'factor.created',
      subjectType: 'factoring_company',
      subjectId: data.id,
      after: row,
    });

    return data.id;
  }

  const { data, error } = await ctx.db
    .from('factoring_companies')
    .update(row)
    .eq('company_id', ctx.companyId)
    .eq('id', input.id)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That factoring company could not be saved.');
  if (data === null) throw new ActionError('That factoring company is no longer there.');

  await audit.record(ctx, {
    action: 'factor.updated',
    subjectType: 'factoring_company',
    subjectId: input.id,
    after: row,
  });

  return input.id;
}

/** Master data: archived, never deleted (rule 2). */
export async function archiveFactor(ctx: Ctx, factorId: string): Promise<void> {
  const { error } = await ctx.db
    .from('factoring_companies')
    .update({ archived_at: new Date().toISOString() })
    .eq('company_id', ctx.companyId)
    .eq('id', factorId);

  if (error) fail(error, 'That factoring company could not be archived.');
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------
export type Submission = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  factorName: string;
  status: FactoringStatus;
  statusLabel: string;
  submittedAt: string;
  advanceCents: number;
  reserveCents: number;
  feeCents: number;
  totalCents: number;
};

export async function listSubmissions(ctx: Ctx): Promise<Submission[]> {
  const { data, error } = await ctx.db
    .from('factoring_submissions')
    .select(
      'id, invoice_id, status, submitted_at, advance_cents, reserve_cents, fee_cents, invoices(invoice_number, total_cents), factoring_companies(name)',
    )
    .eq('company_id', ctx.companyId)
    .order('submitted_at', { ascending: false });

  if (error) fail(error, 'The factoring submissions could not be read.');

  return data.map((row) => ({
    id: row.id,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoices?.invoice_number ?? '—',
    factorName: row.factoring_companies?.name ?? 'A factor',
    status: row.status,
    statusLabel: factoringStatusLabel(row.status),
    submittedAt: row.submitted_at,
    advanceCents: row.advance_cents,
    reserveCents: row.reserve_cents,
    feeCents: row.fee_cents,
    totalCents: row.invoices?.total_cents ?? 0,
  }));
}

/**
 * Send an invoice to the factor.
 *
 * The packet goes to the factor rather than the broker, which is the whole
 * point of factoring: the factor pays, and then chases the broker. The
 * invoice is marked sent at the same time, because from the carrier's side it
 * has been — the money is coming from the factor now.
 */
export async function submitToFactor(
  ctx: Ctx,
  invoiceId: string,
  factorId: string,
  today: string,
): Promise<Submission> {
  const detail = await getInvoice(ctx, invoiceId, today);
  if (detail === null) throw new ActionError('That invoice is no longer there.');
  if (detail.invoice.status === 'void') throw new ActionError('That invoice is void.');
  if (detail.invoice.blockedReason !== null) throw new ActionError(detail.invoice.blockedReason);

  const factors = await listFactors(ctx);
  const factor = factors.find((row) => row.id === factorId);
  if (factor === undefined) throw new ActionError('That factoring company is no longer there.');
  if (factor.problem !== null) throw new ActionError(factor.problem);

  const split = splitAdvance(detail.invoice.totalCents, {
    advanceRateBp: factor.advanceRateBp,
    feeRateBp: factor.feeRateBp,
  });

  await buildPacketFor(ctx, invoiceId);

  if (factor.submissionEmail !== null) {
    const bytes = await packetBytes(ctx, invoiceId);
    if (bytes === null) throw new ActionError('The packet could not be read back.');

    const sent = await emailSender().send({
      to: factor.submissionEmail,
      subject: `Invoice ${detail.invoice.invoiceNumber} for funding`,
      body: [
        `Invoice ${detail.invoice.invoiceNumber} is attached for funding.`,
        detail.invoice.customerName === null
          ? null
          : `Debtor: ${detail.invoice.customerName}.`,
        detail.invoice.loadNumbers.length === 0
          ? null
          : `${detail.invoice.loadNumbers.length === 1 ? 'Load' : 'Loads'} ${detail.invoice.loadNumbers.join(', ')}.`,
      ]
        .filter((part) => part !== null)
        .join(' '),
      attachments: [{ filename: `invoice-${detail.invoice.invoiceNumber}.pdf`, bytes }],
    });

    if (!sent.ok) throw new ActionError(sent.because);
  }

  const { data, error } = await ctx.db
    .from('factoring_submissions')
    .insert({
      company_id: ctx.companyId,
      invoice_id: invoiceId,
      factoring_company_id: factorId,
      advance_cents: split.advanceCents,
      reserve_cents: split.reserveCents,
      fee_cents: split.feeCents,
    })
    .select('id')
    .single();

  if (error) {
    // The unique key is what stops an invoice being factored twice, which
    // would be a carrier paid twice for one load.
    fail(error, 'That invoice has already gone to a factor.');
  }

  const { error: stamped } = await ctx.db
    .from('invoices')
    .update({
      factoring_company_id: factorId,
      status: detail.invoice.status === 'draft' ? 'sent' : detail.invoice.status,
      sent_at: new Date().toISOString(),
      sent_to: factor.submissionEmail,
      sent_by: factor.submissionEmail === null ? 'by hand' : emailSender().name,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', invoiceId);

  if (stamped) fail(stamped, 'That invoice could not be updated.');

  await audit.record(ctx, {
    action: 'invoice.factored',
    subjectType: 'invoice',
    subjectId: invoiceId,
    after: { factor: factor.name, ...split },
  });

  return {
    id: data.id,
    invoiceId,
    invoiceNumber: detail.invoice.invoiceNumber,
    factorName: factor.name,
    status: 'submitted',
    statusLabel: factoringStatusLabel('submitted'),
    submittedAt: new Date().toISOString(),
    advanceCents: split.advanceCents,
    reserveCents: split.reserveCents,
    feeCents: split.feeCents,
    totalCents: detail.invoice.totalCents,
  };
}

/** Where a submission has got to. The factor tells the carrier; this records it. */
export async function moveSubmission(
  ctx: Ctx,
  submissionId: string,
  to: FactoringStatus,
  note: string | null,
): Promise<void> {
  const stamps: Record<string, string> = {};
  if (to === 'advanced') stamps.advanced_at = new Date().toISOString();
  if (to === 'reserve_released') stamps.released_at = new Date().toISOString();

  const { data, error } = await ctx.db
    .from('factoring_submissions')
    .update({ status: to, note, ...stamps })
    .eq('company_id', ctx.companyId)
    .eq('id', submissionId)
    .select('id, invoice_id')
    .maybeSingle();

  if (error) fail(error, 'That submission could not be updated.');
  if (data === null) throw new ActionError('That submission is no longer there.');

  await audit.record(ctx, {
    action: `factoring.${to}`,
    subjectType: 'invoice',
    subjectId: data.invoice_id,
    after: { submissionId, note },
  });
}
