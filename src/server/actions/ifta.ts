'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import * as ifta from '../services/ifta';

/**
 * Thin wrappers. A return is the owner's and accounting's: it is a tax
 * filing, not a dispatch decision.
 */
const BOOKS = ['owner', 'accounting'] as const;

const quarter = z.object({
  year: z.number().int().min(2020).max(2100),
  quarter: z.number().int().min(1).max(4),
});

export const buildQuarter = action(quarter, BOOKS, async (ctx, input) => {
  const id = await ifta.buildQuarter(ctx, input);

  revalidatePath('/costs/ifta');
  return { reportId: id };
});

export const markFiled = action(
  z.object({
    reportId: z.uuid(),
    note: z.string().trim().max(200).optional().default(''),
  }),
  BOOKS,
  async (ctx, input) => {
    await ifta.markFiled(ctx, input.reportId, input.note === '' ? null : input.note);

    revalidatePath('/costs/ifta');
    return { filed: true };
  },
);

export const exportQuarter = action(
  z.object({ reportId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const detail = await ifta.getIftaReport(ctx, input.reportId);
    if (detail === null) return { csv: '' };

    return { csv: ifta.iftaCsv(detail), label: detail.report.label };
  },
  // Reads only: an export must keep working when the account is read-only.
  { readsOnly: true },
);
