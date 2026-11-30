'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import * as costs from '../services/costs';

/**
 * Thin wrappers. Costs are the office's: a dispatcher books loads, and what
 * the fleet spends is for the owner and accounting.
 */
const BOOKS = ['owner', 'accounting'] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day.');

const money = z.union([z.number(), z.string()]).transform((raw, context) => {
  const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/[$,]/g, '');
  const value = Number(text);

  if (!Number.isFinite(value) || value < 0) {
    context.addIssue({ code: 'custom', message: 'Enter an amount in dollars.' });
    return z.NEVER;
  }

  return Math.round(value * 100);
});

const optionalId = z
  .string()
  .optional()
  .default('')
  .transform((raw) => (raw.trim() === '' ? null : raw.trim()))
  .refine(
    (value) => value === null || /^[0-9a-f-]{36}$/i.test(value),
    'That is not something on this fleet.',
  );

export const saveExpense = action(
  z.object({
    id: z.uuid().optional(),
    category: z.enum(costs.EXPENSE_CATEGORIES),
    spentOn: day,
    amount: money,
    vendor: z.string().trim().max(120).optional().default(''),
    note: z.string().trim().max(300).optional().default(''),
    truckId: optionalId,
    driverId: optionalId,
    loadId: optionalId,
    reimburseDriver: z.boolean().optional().default(false),
    deductDriver: z.boolean().optional().default(false),
  }),
  BOOKS,
  async (ctx, input) => {
    const id = await costs.saveExpense(ctx, {
      id: input.id,
      category: input.category,
      spentOn: input.spentOn,
      amountCents: input.amount,
      vendor: input.vendor === '' ? null : input.vendor,
      note: input.note === '' ? null : input.note,
      truckId: input.truckId,
      driverId: input.driverId,
      loadId: input.loadId,
      reimburseDriver: input.reimburseDriver,
      deductDriver: input.deductDriver,
    });

    revalidatePath('/costs');
    return { expenseId: id };
  },
);

export const removeExpense = action(
  z.object({ expenseId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    await costs.removeExpense(ctx, input.expenseId);

    revalidatePath('/costs');
    return { removed: true };
  },
);

export const saveFuel = action(
  z.object({
    id: z.uuid().optional(),
    boughtOn: day,
    state: z
      .string()
      .trim()
      .length(2, 'Two letters, like TN.')
      .transform((raw) => raw.toUpperCase())
      .refine((raw) => /^[A-Z]{2}$/.test(raw), 'Two letters, like TN.'),
    gallons: z.union([z.number(), z.string()]).transform((raw, context) => {
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim());

      if (!Number.isFinite(value) || value <= 0) {
        context.addIssue({ code: 'custom', message: 'Enter the gallons.' });
        return z.NEVER;
      }

      return Math.round(value * 1_000) / 1_000;
    }),
    amount: money,
    truckId: optionalId,
    driverId: optionalId,
    loadId: optionalId,
    vendor: z.string().trim().max(120).optional().default(''),
    reference: z.string().trim().max(80).optional().default(''),
  }),
  BOOKS,
  async (ctx, input) => {
    const id = await costs.saveFuel(ctx, {
      id: input.id,
      boughtOn: input.boughtOn,
      state: input.state,
      gallons: input.gallons,
      amountCents: input.amount,
      truckId: input.truckId,
      driverId: input.driverId,
      loadId: input.loadId,
      vendor: input.vendor === '' ? null : input.vendor,
      reference: input.reference === '' ? null : input.reference,
    });

    revalidatePath('/costs/fuel');
    return { fuelId: id };
  },
);

export const matchFuel = action(
  z.object({ fuelId: z.uuid(), truckId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const result = await costs.matchFuel(ctx, input.fuelId, input.truckId);

    revalidatePath('/costs/fuel');
    return result;
  },
);

export const removeFuel = action(z.object({ fuelId: z.uuid() }), BOOKS, async (ctx, input) => {
  await costs.removeFuel(ctx, input.fuelId);

  revalidatePath('/costs/fuel');
  return { removed: true };
});
