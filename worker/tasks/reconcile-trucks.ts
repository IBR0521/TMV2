import { Environment, Paddle } from '@paddle/paddle-node-sdk';
import type { Task } from 'graphile-worker';
import { quantityChange, truckLimitFor, aiQuotaFor } from '../../src/domain/billing';
import { serviceDb } from '../db';

/**
 * Keeping what Paddle bills in step with the trucks that are actually running.
 *
 * docs/build-plan.md, phase 8 item 3: the extra-truck quantity equals the
 * active trucks above five, and Paddle prorates the difference. A carrier who
 * buys a sixth truck on the 10th pays for twenty days of it, not a month, and
 * one who parks it gets the credit the same way.
 *
 * Only active trucks count, which is the promise the pricing page makes and
 * the Plan screen repeats: "set a parked truck inactive and it stops
 * counting". An archived truck is not a truck anybody is paying for.
 *
 * It calls Paddle only when the two genuinely disagree. Every call is a write
 * the carrier sees as a proration line on their next invoice, and a job that
 * wrote on every run would put one there every five minutes.
 */
const BATCH = 100;

function paddle(): Paddle | null {
  const key = (process.env.PADDLE_API_KEY ?? '').trim();
  if (key === '') return null;

  return new Paddle(key, {
    environment:
      process.env.PADDLE_ENVIRONMENT === 'production'
        ? Environment.production
        : Environment.sandbox,
  });
}

export const reconcileTrucks: Task = async (_payload, helpers) => {
  const api = paddle();
  if (api === null) {
    helpers.logger.info('billing: no PADDLE_API_KEY, so truck counts are not being reconciled');
    return;
  }

  const extraTruckPriceId = (process.env.PADDLE_PRICE_TRUCK ?? '').trim();
  if (extraTruckPriceId === '') {
    helpers.logger.error('billing: PADDLE_PRICE_TRUCK is not set, so no quantity can be moved');
    return;
  }

  const db = serviceDb();

  // Only carriers Paddle is actually billing. A trial has no quantity to move
  // and a cancelled subscription must not be written to at all.
  const { data: paying, error } = await db
    .from('subscriptions')
    .select('company_id, paddle_subscription_id, billed_extra_trucks')
    .eq('provider', 'paddle')
    .in('status', ['active', 'past_due'])
    .not('paddle_subscription_id', 'is', null)
    .limit(BATCH);

  if (error) throw new Error(`billing: the paying carriers could not be read: ${error.message}`);
  if (paying === null || paying.length === 0) return;

  for (const row of paying) {
    const { count, error: countError } = await db
      .from('trucks')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', row.company_id)
      .is('archived_at', null);

    if (countError) {
      helpers.logger.error(
        `billing: the trucks for ${row.company_id} could not be counted: ${countError.message}`,
      );
      continue;
    }

    const wanted = quantityChange(count ?? 0, row.billed_extra_trucks);
    if (wanted === null) continue;

    const subscriptionId = row.paddle_subscription_id;
    if (subscriptionId === null) continue;

    try {
      const current = await api.subscriptions.get(subscriptionId);

      // Paddle replaces the whole item list, so the base price has to be sent
      // back with it. Dropping it here would cancel the base and leave the
      // carrier paying for extra trucks and nothing else.
      const items = current.items
        .filter((item) => item.price?.id !== undefined)
        .map((item) =>
          item.price?.id === extraTruckPriceId
            ? { priceId: extraTruckPriceId, quantity: wanted }
            : { priceId: item.price!.id, quantity: item.quantity },
        )
        .filter((item) => item.quantity > 0);

      // A carrier who has just bought their sixth truck has no extra-truck
      // line yet, so there is nothing to edit and it has to be added.
      if (wanted > 0 && !items.some((item) => item.priceId === extraTruckPriceId)) {
        items.push({ priceId: extraTruckPriceId, quantity: wanted });
      }

      await api.subscriptions.update(subscriptionId, {
        items,
        // Paddle works out the part-month and bills or credits it.
        prorationBillingMode: 'prorated_immediately',
      });

      const limit = truckLimitFor(wanted);
      await db
        .from('subscriptions')
        .update({
          billed_extra_trucks: wanted,
          truck_limit: limit,
          ai_quota: aiQuotaFor(limit),
        })
        .eq('company_id', row.company_id);

      helpers.logger.info(
        `billing: ${row.company_id} now billed for ${wanted} extra trucks (was ${row.billed_extra_trucks})`,
      );
    } catch (cause) {
      // Left as it was, so the next run tries again. Writing our own column
      // after a failed call would tell the app the carrier is covered for a
      // truck Paddle has never heard of.
      helpers.logger.error(
        `billing: the quantity for ${row.company_id} could not be moved: ${String(cause)}`,
      );
    }
  }
};
