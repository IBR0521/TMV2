'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { PHOTO_KINDS } from '@/domain/photo';
import { action } from '../action';
import * as settings from '../services/invoicing-settings';

/**
 * Thin wrappers. The tax rate is typed as a percentage, because that is how
 * it is written on a tax form, and kept as basis points like every other rate.
 */
export const saveInvoicingSettings = action(
  z.object({
    prefix: z
      .string()
      .trim()
      .max(10)
      .optional()
      .default('')
      // A prefix goes on every invoice number a broker files and searches by,
      // so it stays to letters, digits and a dash.
      .refine((raw) => raw === '' || /^[A-Za-z0-9-]+$/.test(raw), 'Letters, numbers and dashes.'),
    nextNumber: z
      .union([z.number(), z.string()])
      .transform((raw, context) => {
        const value = typeof raw === 'number' ? raw : Number(raw.trim());
        if (!Number.isInteger(value) || value < 1) {
          context.addIssue({ code: 'custom', message: 'The next number is a whole number.' });
          return z.NEVER;
        }
        return value;
      }),
    defaultTermsDays: z
      .union([z.number(), z.string()])
      .transform((raw, context) => {
        const value = typeof raw === 'number' ? raw : Number(raw.trim());
        if (!Number.isInteger(value) || value < 0 || value > 180) {
          context.addIssue({ code: 'custom', message: 'Terms are a number of days, up to 180.' });
          return z.NEVER;
        }
        return value;
      }),
    taxEnabled: z.boolean().optional().default(false),
    taxRate: z
      .union([z.number(), z.string()])
      .optional()
      .default(0)
      .transform((raw, context) => {
        const value = typeof raw === 'number' ? raw : Number(String(raw).trim().replace('%', ''));
        if (!Number.isFinite(value) || value < 0 || value > 100) {
          context.addIssue({ code: 'custom', message: 'Enter the tax as a percentage.' });
          return z.NEVER;
        }
        return Math.round(value * 100);
      }),
    taxName: z.string().trim().min(1).max(40).optional().default('Tax'),
    taxInclusive: z.boolean().optional().default(false),
    requires: z.array(z.enum(PHOTO_KINDS)).max(4).optional().default([]),
  }),
  ['owner'],
  async (ctx, input) => {
    await settings.saveInvoicingSettings(ctx, {
      prefix: input.prefix,
      nextNumber: input.nextNumber,
      defaultTermsDays: input.defaultTermsDays,
      taxEnabled: input.taxEnabled,
      taxRateBp: input.taxRate,
      taxName: input.taxName,
      taxInclusive: input.taxInclusive,
      requires: input.requires.filter(
        (kind) => kind === 'pod' || kind === 'bol',
      ),
    });

    revalidatePath('/settings/invoicing');
    return { saved: true };
  },
);
