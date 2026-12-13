'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { FACTORING_STATUSES } from '@/domain/factoring';
import { action } from '../action';
import * as factoring from '../services/factoring';

/**
 * Thin wrappers. Rates arrive as percentages, because that is how a carrier
 * reads their factoring agreement, and are kept as basis points.
 */
const BOOKS = ['owner', 'accounting'] as const;

const percent = (what: string) =>
  z
    .union([z.number(), z.string()])
    .transform((raw, context) => {
      const value = typeof raw === 'number' ? raw : Number(raw.trim().replace('%', ''));
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        context.addIssue({ code: 'custom', message: `Enter the ${what} as a percentage.` });
        return z.NEVER;
      }
      return Math.round(value * 100);
    });

export const saveFactor = action(
  z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, 'Name the factoring company.').max(120),
    submissionEmail: z
      .union([z.email('Enter a valid email address.'), z.literal('')])
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
    advanceRate: percent('advance'),
    feeRate: percent('fee'),
    notes: z
      .string()
      .trim()
      .max(500)
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
  }),
  ['owner'],
  async (ctx, input) => {
    const id = await factoring.saveFactor(ctx, {
      id: input.id,
      name: input.name,
      submissionEmail: input.submissionEmail,
      advanceRateBp: input.advanceRate,
      feeRateBp: input.feeRate,
      notes: input.notes,
    });

    revalidatePath('/billing/factoring');
    return { id };
  },
);

export const archiveFactor = action(
  z.object({ factorId: z.uuid() }),
  ['owner'],
  async (ctx, input) => {
    await factoring.archiveFactor(ctx, input.factorId);
    revalidatePath('/billing/factoring');
    return { archived: true };
  },
);

export const submitToFactor = action(
  z.object({ invoiceId: z.uuid(), factorId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const submission = await factoring.submitToFactor(
      ctx,
      input.invoiceId,
      input.factorId,
      new Date().toISOString().slice(0, 10),
    );

    revalidatePath('/billing');
    revalidatePath('/billing/factoring');
    revalidatePath(`/billing/invoices/${input.invoiceId}`);
    return submission;
  },
  { limit: 'email' },
);

export const moveSubmission = action(
  z.object({
    submissionId: z.uuid(),
    to: z.enum(FACTORING_STATUSES),
    note: z
      .string()
      .trim()
      .max(300)
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
  }),
  BOOKS,
  async (ctx, input) => {
    await factoring.moveSubmission(ctx, input.submissionId, input.to, input.note);

    revalidatePath('/billing/factoring');
    return { moved: true };
  },
);
