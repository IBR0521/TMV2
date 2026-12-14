'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { US_TIMEZONES } from '@/domain/facilities';
import { action } from '../action';
import * as rateCon from '../services/rate-con';

/**
 * Thin wrappers. No schema here carries a company_id, and none of them decides
 * anything about the draft: what is believable is src/domain/rate-con.ts, and
 * what gets written is src/server/services/rate-con.ts.
 */
const DISPATCH = ['owner', 'dispatcher'] as const;

const mime = z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .default('')
    .transform((value) => (value === '' ? null : value));

/** A wall clock as the browser's datetime-local sends it, or nothing. */
const wallClock = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine(
    (raw) => raw === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw),
    'Enter the appointment as a date and a time.',
  )
  .transform((raw) => (raw === '' ? null : raw.slice(0, 16)));

/**
 * Where to put the rate con. The server names the path, so a browser can only
 * ever upload inside its own carrier's folder — and the storage policy checks
 * it again on top of that.
 */
export const requestRateConUpload = action(
  z.object({ mime }),
  DISPATCH,
  async (ctx, input) => ({ path: rateCon.uploadPath(ctx, input.mime) }),
  { limit: 'upload' },
);

export const startRateCon = action(
  z.object({
    path: z.string().trim().min(1).max(300),
    mime,
    sizeBytes: z.number().int().positive().max(26_214_400),
  }),
  DISPATCH,
  async (ctx, input) => {
    const documentId = await rateCon.startRateCon(ctx, input);
    revalidatePath('/loads/new');
    return { documentId };
  },
);

/** What the screen polls while the worker is reading. */
export const rateConState = action(
  z.object({ documentId: z.uuid() }),
  DISPATCH,
  async (ctx, input) => {
    const view = await rateCon.getRateCon(ctx, input.documentId);
    return { status: view?.status ?? null };
  },
  // Reads only: it asks how a reading is getting on.
  { readsOnly: true },
);

export const confirmRateCon = action(
  z.object({
    documentId: z.uuid(),
    customerId: z
      .union([z.uuid(), z.literal('')])
      .optional()
      .default('')
      .transform((value) => (value === '' ? null : value)),
    brokerRef: optionalText(60),
    totalMiles: z
      .union([z.number(), z.string()])
      .optional()
      .default('')
      .transform((raw) => {
        if (typeof raw === 'number') return raw;
        const cleaned = raw.trim().replace(/,/g, '');
        return cleaned === '' ? null : Number(cleaned);
      })
      .refine(
        (value) => value === null || (Number.isInteger(value) && value >= 0 && value <= 20_000),
        'Enter the miles as a whole number.',
      ),
    stops: z
      .array(
        z.object({
          facilityId: z
            .union([z.uuid(), z.literal('')])
            .optional()
            .default('')
            .transform((value) => (value === '' ? null : value)),
          timezone: z.enum(US_TIMEZONES.map((entry) => entry.zone)),
          apptStart: wallClock,
          apptEnd: wallClock,
          reference: optionalText(60),
        }),
      )
      .min(1)
      .max(20),
  }),
  DISPATCH,
  async (ctx, input) => {
    const loadId = await rateCon.createLoadFromDraft(ctx, input);
    revalidatePath('/loads');
    revalidatePath('/today');
    revalidatePath(`/loads/${loadId}`);
    return { loadId };
  },
);

/**
 * Making the stops the reading found.
 *
 * Nothing about money: no charge, no status, no customer. The checks that
 * refused this reading refused it over a missing rate and a missing pickup,
 * and both are still missing afterwards — the load still cannot be booked
 * until somebody supplies them. What this removes is the retyping.
 */
export const makeStopsFromReading = action(
  z.object({ loadId: z.uuid() }),
  DISPATCH,
  async (ctx, input) => {
    const stops = await rateCon.useTheReading(ctx, input.loadId);
    revalidatePath(`/loads/${input.loadId}`);
    return { stops };
  },
);
