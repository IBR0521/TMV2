'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import { asDriver } from '../services/driver';
import { questionLine } from '../services/driver-pay';
import { statementUrl } from '../services/statement';

/**
 * What a driver does with their own pay: open the statement, and ask about a
 * line they do not recognise.
 *
 * Both are theirs alone. The statement is signed through their own session,
 * so RLS decides whether there is anything to sign, and the question goes
 * through a database function that proves the line is on a settlement of
 * theirs before it writes anything.
 */
const DRIVER = ['driver'] as const;

export const openMyStatement = action(
  z.object({ settlementId: z.uuid() }),
  DRIVER,
  async (ctx, input) => ({ url: await statementUrl(ctx, input.settlementId) }),
  // Reads only: a driver can always read their own statement.
  { readsOnly: true },
);

export const questionMyPay = action(
  z.object({
    lineId: z.uuid(),
    note: z.string().trim().min(3, 'Say what looks wrong.').max(400),
  }),
  DRIVER,
  async (ctx, input) => {
    await questionLine(asDriver(ctx), input.lineId, input.note);

    revalidatePath('/d/pay');
    revalidatePath('/pay', 'layout');
    return { asked: true };
  },
);
