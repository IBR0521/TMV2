'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseMoneyToCents } from '@/domain/load';
import { action } from '../action';
import * as billing from '../services/billing';
import { buildPacketFor, packetUrl } from '../services/packet';

/**
 * Thin wrappers. No schema carries a company_id, and none of them decides
 * anything about the money: the arithmetic is src/domain/invoice.ts and the
 * writing is src/server/services/billing.ts.
 *
 * Accounting and the owner. A dispatcher sees the load, not the bill
 * (src/ui/navigation.ts).
 */
const BOOKS = ['owner', 'accounting'] as const;

const today = (): string => new Date().toISOString().slice(0, 10);

const money = z
  .string()
  .trim()
  .min(1, 'Enter an amount.')
  .transform((raw, context) => {
    const cents = parseMoneyToCents(raw);
    if (cents === null || cents <= 0) {
      context.addIssue({ code: 'custom', message: 'That is not an amount.' });
      return z.NEVER;
    }
    return cents;
  });

const date = z
  .string()
  .trim()
  .refine((raw) => /^\d{4}-\d{2}-\d{2}$/.test(raw), 'Enter a date.');

export const invoiceLoad = action(
  z.object({ loadId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const invoiceId = await billing.invoiceLoad(ctx, input.loadId);

    revalidatePath('/billing');
    revalidatePath(`/loads/${input.loadId}`);
    return { invoiceId };
  },
);

export const sendInvoice = action(
  z.object({ invoiceId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const sent = await billing.sendInvoice(ctx, input.invoiceId, today());

    revalidatePath('/billing');
    revalidatePath(`/billing/invoices/${input.invoiceId}`);
    revalidatePath('/today');
    return sent;
  },
  { limit: 'email' },
);

/**
 * Build it again: a document has turned up since, or the carrier's details
 * have been filled in. Any invoice that is not void, sent ones included —
 * the charges do not change, only the pages around them.
 */
export const rebuildPacket = action(
  z.object({ invoiceId: z.uuid() }),
  BOOKS,
  async (ctx, input) => {
    const packet = await buildPacketFor(ctx, input.invoiceId);

    revalidatePath(`/billing/invoices/${input.invoiceId}`);
    return packet;
  },
);

/** A link to the packet, for the office to look at or hand over. */
export const openPacket = action(
  z.object({ invoiceId: z.uuid() }),
  BOOKS,
  async (ctx, input) => ({ url: await packetUrl(ctx, input.invoiceId) }),
  // Reads only: a carrier can always look at its own paperwork.
  { readsOnly: true },
);

export const voidInvoice = action(
  z.object({
    invoiceId: z.uuid(),
    reason: z.string().trim().min(1, 'Say why, for the record.').max(300),
  }),
  BOOKS,
  async (ctx, input) => {
    await billing.voidInvoice(ctx, input.invoiceId, input.reason);

    revalidatePath('/billing');
    revalidatePath(`/billing/invoices/${input.invoiceId}`);
    return { voided: true };
  },
);

export const recordPayment = action(
  z.object({
    customerId: z
      .union([z.uuid(), z.literal('')])
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
    amount: money,
    receivedOn: date,
    method: z.enum(['check', 'ach', 'wire', 'card', 'cash', 'factoring', 'other']),
    reference: z
      .string()
      .trim()
      .max(60)
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
    notes: z
      .string()
      .trim()
      .max(500)
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
    allocations: z
      .array(z.object({ invoiceId: z.uuid(), amount: z.string().trim() }))
      .max(100)
      .optional()
      .default([]),
  }),
  BOOKS,
  async (ctx, input) => {
    const paymentId = await billing.recordPayment(
      ctx,
      {
        customerId: input.customerId,
        amountCents: input.amount,
        receivedOn: input.receivedOn,
        method: input.method,
        reference: input.reference,
        notes: input.notes,
        allocations: input.allocations
          .map((entry) => ({
            invoiceId: entry.invoiceId,
            amountCents: parseMoneyToCents(entry.amount) ?? 0,
          }))
          .filter((entry) => entry.amountCents > 0),
      },
      today(),
    );

    revalidatePath('/billing');
    revalidatePath('/billing/payments');
    return { paymentId };
  },
);

export const voidPayment = action(
  z.object({
    paymentId: z.uuid(),
    reason: z.string().trim().min(1, 'Say why, for the record.').max(300),
  }),
  BOOKS,
  async (ctx, input) => {
    await billing.voidPayment(ctx, input.paymentId, input.reason, today());

    revalidatePath('/billing');
    revalidatePath('/billing/payments');
    return { voided: true };
  },
);
