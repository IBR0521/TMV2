'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import * as settlements from '../services/settlements';
import { statementUrl } from '../services/statement';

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

export const buildThisWeek = action(
  z.object({
    /** A day in the week to build. Empty means the one that has just closed. */
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.requestWeekBuild(ctx, input.day);
    revalidatePath('/pay');
    return { asked: true };
  },
);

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
    // What the carrier can find this run by at the bank: a cheque run, an ACH
    // batch number, a date somebody wrote on a spreadsheet.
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

export const exportPayRun = action(
  z.object({ periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  OFFICE,
  async (ctx, input) => ({ csv: await settlements.payRunCsv(ctx, input.periodStart) }),
  // Reads only: a statement and a pay run are records, not changes.
  { readsOnly: true },
);

// ---------------------------------------------------------------------------
// How a driver is paid
// ---------------------------------------------------------------------------
/**
 * The pay profile is the owner's: a rate is what a driver was promised, and
 * changing it changes every week after it.
 */
const OWNER = ['owner'] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day.');

export const setPayProfile = action(
  z
    .object({
      driverId: z.uuid(),
      basis: z.enum(['per_mile', 'percent', 'flat', 'hourly']),
      /** Dollars for per mile, a load or an hour; ignored for a percentage. */
      rate: z.union([z.number(), z.string()]).optional().default(''),
      /** A percentage, as it is said out loud: 28 means 28%. */
      percent: z.union([z.number(), z.string()]).optional().default(''),
      minimum: z.union([z.number(), z.string()]).optional().default(''),
      effectiveFrom: day,
      notes: z.string().trim().max(300).optional().default(''),
    })
    .transform((input, context) => {
      const money = (raw: number | string): number | null => {
        const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/[$,]/g, '');
        if (text === '') return null;
        const value = Number(text);
        return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
      };

      const rateCents = money(input.rate);
      const minimumCents = money(input.minimum);

      const percentText =
        typeof input.percent === 'number' ? String(input.percent) : input.percent.trim().replace('%', '');
      const percent = percentText === '' ? null : Number(percentText);
      const percentBp =
        percent === null || !Number.isFinite(percent) || percent <= 0 || percent > 100
          ? null
          : Math.round(percent * 100);

      if (input.basis === 'percent') {
        if (percentBp === null) {
          context.addIssue({ code: 'custom', path: ['percent'], message: 'Enter the percentage.' });
          return z.NEVER;
        }
      } else if (rateCents === null || rateCents === 0) {
        context.addIssue({ code: 'custom', path: ['rate'], message: 'Enter the rate.' });
        return z.NEVER;
      }

      return {
        driverId: input.driverId,
        basis: input.basis,
        rateCents: input.basis === 'percent' ? 0 : (rateCents ?? 0),
        percentBp: input.basis === 'percent' ? (percentBp ?? 0) : 0,
        minimumCents,
        effectiveFrom: input.effectiveFrom,
        notes: input.notes === '' ? null : input.notes,
      };
    }),
  OWNER,
  async (ctx, input) => {
    await settlements.setPayProfile(ctx, input);

    revalidatePath(`/fleet/drivers/${input.driverId}`);
    return { saved: true };
  },
);

export const addDeduction = action(
  z.object({
    driverId: z.uuid(),
    kind: z.enum(['insurance', 'lease', 'escrow', 'other']),
    description: z.string().trim().min(2, 'Say what it is for.').max(120),
    amount: money,
    frequency: z.enum(['weekly', 'monthly']).optional().default('weekly'),
  }),
  OWNER,
  async (ctx, input) => {
    await settlements.addDeduction(ctx, {
      driverId: input.driverId,
      kind: input.kind,
      description: input.description,
      amountCents: input.amount,
      frequency: input.frequency,
    });

    revalidatePath(`/fleet/drivers/${input.driverId}`);
    return { added: true };
  },
);

export const endDeduction = action(
  z.object({ driverId: z.uuid(), deductionId: z.uuid(), on: day }),
  OWNER,
  async (ctx, input) => {
    await settlements.endDeduction(ctx, input.deductionId, input.on);

    revalidatePath(`/fleet/drivers/${input.driverId}`);
    return { stopped: true };
  },
);

export const recordAdvance = action(
  z.object({
    driverId: z.uuid(),
    paidOn: day,
    amount: money,
    note: z.string().trim().max(160).optional().default(''),
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.recordAdvance(ctx, {
      driverId: input.driverId,
      paidOn: input.paidOn,
      amountCents: input.amount,
      note: input.note === '' ? null : input.note,
    });

    revalidatePath(`/fleet/drivers/${input.driverId}`);
    return { recorded: true };
  },
);

export const voidAdvance = action(
  z.object({
    driverId: z.uuid(),
    advanceId: z.uuid(),
    reason: z.string().trim().min(3, 'Say why, for the record.').max(200),
  }),
  OFFICE,
  async (ctx, input) => {
    await settlements.voidAdvance(ctx, input.advanceId, input.reason);

    revalidatePath(`/fleet/drivers/${input.driverId}`);
    return { voided: true };
  },
);

export const openStatement = action(
  z.object({ settlementId: z.uuid() }),
  OFFICE,
  async (ctx, input) => ({ url: await statementUrl(ctx, input.settlementId) }),
  // Reads only: a statement and a pay run are records, not changes.
  { readsOnly: true },
);
