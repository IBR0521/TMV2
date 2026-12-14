'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AUTOMATION_MODES } from '@/domain/automation';
import { action } from '../action';
import * as automation from '../services/automation';

/**
 * Phase 1 only. Putting a row in automation_test_pings fires the trigger that
 * writes the events row and queues the worker job in one transaction, which is
 * how the whole pipe is checked before loads exist.
 */
export const sendTestPing = action(
  z.object({ note: z.string().trim().max(200).optional().default('Test event') }),
  ['owner', 'dispatcher', 'accounting'],
  async (ctx, input) => {
    const id = await automation.sendTestPing(ctx, input.note);
    return { pingId: id };
  },
);

/** One rule's mode. The owner's call: it decides what TruckMates does unasked. */
export const setRuleMode = action(
  z.object({
    ruleKey: z.string().min(1).max(80),
    mode: z.enum(AUTOMATION_MODES),
  }),
  ['owner'],
  async (ctx, input) => {
    await automation.setRuleMode(ctx, input.ruleKey, input.mode);
    revalidatePath('/settings/automation');
    return { saved: true };
  },
);
