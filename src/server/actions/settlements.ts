'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import * as settlements from '../services/settlements';

/**
 * Thin wrappers (CLAUDE.md: actions hold nothing but the schema and the
 * call). Who may approve pay is the carrier's own setting and is checked in
 * the service, because the roles alone cannot say it.
 */
const OFFICE = ['owner', 'accounting'] as const;

const money = z
  .union([z.number(), z.string()])
  .transform((raw, context) => {
    const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/[$,]/g, '');
    const value = Number(text);

    if (!Number.isFinite(value) || value < 0) {
      context.addIssue({ code: 'custom', message: 'Enter an amount in dollars.' });
      return z.NEVER;
    }

    return Math.round(value * 100);
  });

export const addSettlementLine = action(
  z.object({
    settlementId: z.uuid(),
    kind: z.enum(['earning', 'deduction', 'reimbursement', 'adjustment']),
    description: z.string().trim().min(2, 'Say what it is for.').max(160),
    amount: money,
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.addLine(ctx, {
      settlementId: input.settlementId,
      kind: input.kind,
      description: input.description,
      amountCents: input.amount,
    });

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { added: true };
  },
);

export const removeSettlementLine = action(
  z.object({ settlementId: z.uuid(), lineId: z.uuid() }),
  OFFICE,
  async (ctx, input) => {
    await settlements.removeLine(ctx, input.lineId);

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { removed: true };
  },
);

export const includeHeldLoad = action(
  z.object({ settlementId: z.uuid(), loadId: z.uuid() }),
  OFFICE,
  async (ctx, input) => {
    await settlements.includeHeldLoad(ctx, input.settlementId, input.loadId);

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { included: true };
  },
);

export const setSettlementHours = action(
  z.object({
    settlementId: z.uuid(),
    hours: z
      .union([z.number(), z.string()])
      .transform((raw, context) => {
        const value = typeof raw === 'number' ? raw : Number(String(raw).trim());

        if (!Number.isFinite(value) || value < 0 || value > 200) {
          context.addIssue({ code: 'custom', message: 'Enter the hours worked.' });
          return z.NEVER;
        }

        return Math.round(value * 100) / 100;
      }),
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.setHours(ctx, input.settlementId, input.hours);

    revalidatePath(`/pay/${input.settlementId}`);
    return { saved: true };
  },
);

export const rebuildSettlement = action(
  z.object({ settlementId: z.uuid() }),
  OFFICE,
  async (ctx, input) => {
    await settlements.rebuild(ctx, input.settlementId);

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { rebuilt: true };
  },
);

export const buildThisWeek = action(z.object({}), OFFICE, async (ctx) => {
  await settlements.requestWeekBuild(ctx);
  revalidatePath('/pay');
  return { asked: true };
});

export const approveSettlement = action(
  z.object({ settlementId: z.uuid() }),
  OFFICE,
  async (ctx, input) => {
    await settlements.approve(ctx, input.settlementId);

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { approved: true };
  },
);

export const approveWeek = action(
  z.object({ periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  OFFICE,
  async (ctx, input) => {
    const result = await settlements.approveWeek(ctx, input.periodStart);

    revalidatePath('/pay');
    return result;
  },
);

export const markSettlementsPaid = action(
  z.object({
    settlementIds: z.array(z.uuid()).min(1).max(200),
    reference: z.string().trim().max(80).optional().default(''),
  }),
  OFFICE,
  async (ctx, input) => {
    const paid = await settlements.markPaid(
      ctx,
      input.settlementIds,
      input.reference === '' ? null : input.reference,
    );

    revalidatePath('/pay');
    return { paid };
  },
);

export const voidSettlement = action(
  z.object({
    settlementId: z.uuid(),
    reason: z.string().trim().min(3, 'Say why it is being voided.').max(200),
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.voidSettlement(ctx, input.settlementId, input.reason);

    revalidatePath(`/pay/${input.settlementId}`);
    revalidatePath('/pay');
    return { voided: true };
  },
);
