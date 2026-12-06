import { PHOTO_KINDS, type PhotoKind } from '@/domain/photo';
import type { TaxDefaults } from '@/domain/invoice';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * What a carrier decides about their own invoices.
 *
 * Numbering, terms, tax and which documents an invoice cannot go out
 * without (docs/spec/screens.md, row 27). All of it is read every time an
 * invoice is drafted or sent, so it is one row on companies rather than a
 * settings table nobody reads twice.
 */
export type InvoicingSettings = {
  /** What invoice numbers look like, and the next one. */
  prefix: string;
  nextNumber: number;
  defaultTermsDays: number;
  tax: TaxDefaults;
  /** Document kinds that block an invoice until they are there. */
  requires: PhotoKind[];
};

/** The kinds a carrier can insist on. A rate con is ours, not the dock's. */
export const REQUIRABLE: readonly PhotoKind[] = PHOTO_KINDS.filter(
  (kind) => kind === 'pod' || kind === 'bol',
);

export async function getInvoicingSettings(ctx: Ctx): Promise<InvoicingSettings> {
  const [company, sequence] = await Promise.all([
    ctx.db
      .from('companies')
      .select(
        'default_payment_terms_days, tax_enabled, tax_rate_bp, tax_name, tax_inclusive, invoice_requires',
      )
      .eq('id', ctx.companyId)
      .single(),
    ctx.db
      .from('number_sequences')
      .select('prefix, next_value')
      .eq('company_id', ctx.companyId)
      .eq('name', 'invoice')
      .maybeSingle(),
  ]);

  if (company.error) fail(company.error, 'The invoicing settings could not be read.');
  if (sequence.error) fail(sequence.error, 'The invoice numbering could not be read.');

  return {
    prefix: sequence.data?.prefix ?? '',
    nextNumber: Number(sequence.data?.next_value ?? 1000),
    defaultTermsDays: company.data.default_payment_terms_days,
    tax: {
      enabled: company.data.tax_enabled,
      // The domain works in percentages, because that is how a rate is
      // written on a tax form; the column is basis points, like every other
      // rate in TruckMates.
      rate: company.data.tax_rate_bp / 100,
      name: company.data.tax_name,
      inclusive: company.data.tax_inclusive,
    },
    requires: (company.data.invoice_requires ?? []).filter((kind): kind is PhotoKind =>
      (REQUIRABLE as readonly string[]).includes(kind),
    ),
  };
}

export type SettingsInput = {
  prefix: string;
  /** Only ever moved forward: see below. */
  nextNumber: number;
  defaultTermsDays: number;
  taxEnabled: boolean;
  taxRateBp: number;
  taxName: string;
  taxInclusive: boolean;
  requires: PhotoKind[];
};

export async function saveInvoicingSettings(ctx: Ctx, input: SettingsInput): Promise<void> {
  const before = await getInvoicingSettings(ctx);

  // Numbering only ever goes forward. Setting it back would hand out a number
  // some invoice already has, and two invoices with one number is a carrier
  // explaining themselves to an auditor.
  if (input.nextNumber < before.nextNumber) {
    throw new ActionError(
      `Invoice numbers only go forward. The next one is ${before.nextNumber}.`,
    );
  }

  const { error } = await ctx.db
    .from('companies')
    .update({
      default_payment_terms_days: input.defaultTermsDays,
      tax_enabled: input.taxEnabled,
      tax_rate_bp: input.taxRateBp,
      tax_name: input.taxName,
      tax_inclusive: input.taxInclusive,
      invoice_requires: input.requires,
    })
    .eq('id', ctx.companyId);

  if (error) fail(error, 'Those settings could not be saved.');

  const { error: numbering } = await ctx.db
    .from('number_sequences')
    .update({ prefix: input.prefix, next_value: input.nextNumber })
    .eq('company_id', ctx.companyId)
    .eq('name', 'invoice');

  if (numbering) fail(numbering, 'The invoice numbering could not be saved.');

  await audit.record(ctx, {
    action: 'invoicing.settings_changed',
    subjectType: 'company',
    subjectId: ctx.companyId,
    before: { ...before, tax: { ...before.tax } },
    after: {
      prefix: input.prefix,
      nextNumber: input.nextNumber,
      defaultTermsDays: input.defaultTermsDays,
      taxEnabled: input.taxEnabled,
      taxRateBp: input.taxRateBp,
      taxInclusive: input.taxInclusive,
      requires: input.requires,
    },
  });
}
