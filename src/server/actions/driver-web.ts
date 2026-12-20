'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { PHOTO_KINDS } from '@/domain/photo';
import { COMPLIANCE_KINDS } from '@/domain/fleet';
import { action } from '../action';
import { asDriver } from '../services/driver';
import { recordStop, sendPaper } from '../services/driver-web';

/**
 * What a driver does on the website: record a stop, and send a paper.
 *
 * Both write a driver fact through the driver's own session, the same fact the
 * phone app writes (src/server/services/driver-web.ts). Drivers only; the
 * office records stop times on the load page, with a time of its choosing.
 */
const DRIVER = ['driver'] as const;

function refreshDriverPages(loadId: string | null): void {
  revalidatePath('/today');
  revalidatePath('/loads');
  if (loadId !== null) revalidatePath(`/loads/${loadId}`);
  revalidatePath('/settings');
}

export const recordMyStop = action(
  z.object({
    loadId: z.uuid(),
    stopId: z.uuid(),
    kind: z.enum(['arrived', 'departed']),
  }),
  DRIVER,
  async (ctx, input) => {
    await recordStop(asDriver(ctx), input, new Date());
    refreshDriverPages(input.loadId);
    return { recorded: true };
  },
);

const Sizes = {
  id: z.uuid(),
  sizeBytes: z.number().int().positive().max(26_214_400),
  pages: z.number().int().positive().max(40),
};

export const sendMyPaper = action(
  z.discriminatedUnion('subject', [
    z.object({
      ...Sizes,
      subject: z.literal('load'),
      loadId: z.uuid(),
      stopId: z.uuid().nullable(),
      kind: z.enum(PHOTO_KINDS),
    }),
    z.object({
      ...Sizes,
      subject: z.literal('me'),
      kind: z.enum(COMPLIANCE_KINDS),
    }),
  ]),
  DRIVER,
  async (ctx, input) => {
    await sendPaper(asDriver(ctx), input, new Date());
    refreshDriverPages(input.subject === 'load' ? input.loadId : null);
    return { sent: true };
  },
);
