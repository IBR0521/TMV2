'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { UNIT_KINDS, WORK_ORDER_STATUSES } from '@/domain/maintenance';
import { action } from '../action';
import * as maintenance from '../services/maintenance';

/**
 * Thin wrappers. Maintenance belongs to the whole office: a dispatcher knows
 * the truck is making a noise, the owner decides it goes in, and accounting
 * has the bill from the shop in their hand.
 */
const FLEET = ['owner', 'dispatcher', 'accounting'] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day.');

const money = z.union([z.number(), z.string()]).transform((raw, context) => {
  const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/[$,]/g, '');
  const value = text === '' ? 0 : Number(text);

  if (!Number.isFinite(value) || value < 0) {
    context.addIssue({ code: 'custom', message: 'Enter an amount in dollars.' });
    return z.NEVER;
  }

  return Math.round(value * 100);
});

/** A whole number of miles or days, or nothing at all. */
const count = z
  .union([z.number(), z.string()])
  .optional()
  .default('')
  .transform((raw, context) => {
    const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/,/g, '');
    if (text === '') return null;

    const value = Number(text);
    if (!Number.isInteger(value) || value <= 0) {
      context.addIssue({ code: 'custom', message: 'Enter a whole number, or leave it empty.' });
      return z.NEVER;
    }

    return value;
  });

const reading = z
  .union([z.number(), z.string()])
  .optional()
  .default('')
  .transform((raw, context) => {
    const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/,/g, '');
    if (text === '') return null;

    const value = Number(text);
    if (!Number.isInteger(value) || value < 0) {
      context.addIssue({ code: 'custom', message: 'Enter the reading in whole miles.' });
      return z.NEVER;
    }

    return value;
  });

const optionalDay = z
  .string()
  .optional()
  .default('')
  .transform((raw, context) => {
    const text = raw.trim();
    if (text === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      context.addIssue({ code: 'custom', message: 'Pick a day.' });
      return z.NEVER;
    }
    return text;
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

export const saveSchedule = action(
  z.object({
    id: z.uuid().optional(),
    unitType: z.enum(UNIT_KINDS),
    unitId: z.uuid('Pick the unit.'),
    task: z.string().trim().min(1, 'Say what the service is.').max(120),
    intervalMiles: count,
    intervalDays: count,
    lastDoneOn: optionalDay,
    lastDoneOdometer: reading,
  }),
  FLEET,
  async (ctx, input) => {
    const id = await maintenance.saveSchedule(ctx, {
      id: input.id,
      unitType: input.unitType,
      unitId: input.unitId,
      task: input.task,
      intervalMiles: input.intervalMiles,
      intervalDays: input.intervalDays,
      lastDoneOn: input.lastDoneOn,
      lastDoneOdometer: input.lastDoneOdometer,
    });

    revalidatePath('/fleet/maintenance');
    return { scheduleId: id };
  },
);

export const archiveSchedule = action(
  z.object({ scheduleId: z.uuid() }),
  FLEET,
  async (ctx, input) => {
    await maintenance.archiveSchedule(ctx, input.scheduleId);

    revalidatePath('/fleet/maintenance');
    return { archived: true };
  },
);

export const saveWorkOrder = action(
  z.object({
    id: z.uuid().optional(),
    unitType: z.enum(UNIT_KINDS),
    unitId: z.uuid('Pick the unit.'),
    scheduleId: optionalId,
    description: z.string().trim().min(1, 'Say what the shop is doing.').max(300),
    status: z.enum(WORK_ORDER_STATUSES),
    vendor: z.string().trim().max(120).optional().default(''),
    cost: money.optional().default(0),
    odometerMiles: reading,
    openedOn: day,
    completedOn: optionalDay,
    note: z.string().trim().max(500).optional().default(''),
  }),
  FLEET,
  async (ctx, input) => {
    const id = await maintenance.saveWorkOrder(ctx, {
      id: input.id,
      unitType: input.unitType,
      unitId: input.unitId,
      scheduleId: input.scheduleId,
      description: input.description,
      status: input.status,
      vendor: input.vendor === '' ? null : input.vendor,
      costCents: input.cost,
      odometerMiles: input.odometerMiles,
      openedOn: input.openedOn,
      completedOn: input.completedOn,
      note: input.note === '' ? null : input.note,
    });

    revalidatePath('/fleet/maintenance');
    revalidatePath('/costs');
    return { workOrderId: id };
  },
);

export const voidWorkOrder = action(
  z.object({ workOrderId: z.uuid() }),
  FLEET,
  async (ctx, input) => {
    await maintenance.voidWorkOrder(ctx, input.workOrderId);

    revalidatePath('/fleet/maintenance');
    revalidatePath('/costs');
    return { voided: true };
  },
);

export const openFromSchedule = action(
  z.object({ scheduleId: z.uuid() }),
  FLEET,
  async (ctx, input) => {
    const id = await maintenance.openFromSchedule(ctx, input.scheduleId);

    revalidatePath('/fleet/maintenance');
    return { workOrderId: id };
  },
);
