import { cache } from 'react';
import { type Access, accessOf } from '@/domain/trial';
import type { Ctx } from '../context';
import { getEntitlements } from './entitlements';

/**
 * Whether this account may still write, and what to tell it.
 *
 * CLAUDE.md rule 6: the subscriptions row is the only source, read through
 * getEntitlements. The decision itself is in src/domain/trial.ts, where it
 * can be tested a day at a time; this only asks the database what the plan
 * says and what the time is.
 *
 * Cached for the request, because the office layout draws the banner and the
 * action wrapper checks the same thing on the same request, and one subscription
 * row is enough for both.
 */
export const accessFor = cache(async (ctx: Ctx): Promise<Access> => {
  const plan = await getEntitlements(ctx);

  return accessOf(
    {
      status: plan.status,
      founding: plan.plan === 'founding',
      trialEndsAt: plan.trialEndsAt,
      currentPeriodEnd: plan.currentPeriodEnd,
    },
    new Date(),
  );
});
