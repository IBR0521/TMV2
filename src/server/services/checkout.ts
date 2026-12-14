import { extraTrucksFor } from '@/domain/billing';
import { paddlePrices } from '@/env';
import type { Ctx } from '../context';
import { ActionError } from '../errors';
import { fail } from '../db/errors';

/**
 * What the Pick a plan button needs to open a Paddle checkout.
 *
 * The company id travels in Paddle's custom data, set here on the server and
 * never taken from the browser. That is what lets the webhook work out whose
 * subscription it is being told about: the first event arrives before we have
 * any Paddle ids to match on, so it is the only moment the link can be made.
 * A company id posted from a page would be a page that could buy a plan for
 * somebody else.
 *
 * The quantities are worked out here too, for the same reason. A carrier with
 * nine trucks pays for four extra ones whether or not their browser agrees.
 */
export type CheckoutPlan = {
  items: { priceId: string; quantity: number }[];
  companyId: string;
  /** For Paddle's receipt and for matching a customer we have seen before. */
  email: string;
  paddleCustomerId: string | null;
};

export async function checkoutPlan(ctx: Ctx, period: 'monthly' | 'yearly'): Promise<CheckoutPlan> {
  const prices = paddlePrices(period);

  if (prices.base === '' || prices.extraTruck === '') {
    // Said plainly rather than opening an empty checkout. Until the ids are
    // set this is a button that cannot work, and a carrier staring at a blank
    // overlay has no way of knowing that.
    throw new ActionError('Paying is not switched on yet. Nothing has been charged.');
  }

  const { count, error } = await ctx.db
    .from('trucks')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', ctx.companyId)
    .is('archived_at', null);

  if (error) fail(error, 'The trucks could not be counted.');

  const activeTrucks = count ?? 0;
  const extra = extraTrucksFor(activeTrucks);

  const { data: subscription } = await ctx.db
    .from('subscriptions')
    .select('paddle_customer_id')
    .eq('company_id', ctx.companyId)
    .maybeSingle();

  const items = [{ priceId: prices.base, quantity: 1 }];
  // Paddle refuses an item with quantity zero, so a carrier inside the
  // included five is sent the base price alone.
  if (extra > 0) items.push({ priceId: prices.extraTruck, quantity: extra });

  return {
    items,
    companyId: ctx.companyId,
    email: ctx.email,
    paddleCustomerId: subscription?.paddle_customer_id ?? null,
  };
}
