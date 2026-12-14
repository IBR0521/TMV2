import type { Task } from 'graphile-worker';
import {
  aiQuotaFor,
  periodFrom,
  statusFrom,
  truckLimitFor,
  weActOn,
  type PaddleStatus,
} from '../../src/domain/billing';
import { verifyPaddleSignature } from '../../src/domain/paddle-signature';
import { serviceDb } from '../db';

/**
 * Turning what Paddle said into what the carrier may do.
 *
 * This is the only thing that writes subscriptions (CLAUDE.md rule 6). The
 * website cannot: app/api/webhooks/paddle is a letterbox with no key, and the
 * browser has select on that table and nothing else. So a plan changes here
 * or it does not change.
 *
 * The signature is checked again, even though the route already checked it.
 * That is not belt and braces for its own sake: the letterbox is reachable by
 * anybody holding the anon key, so a row in billing_events is only a claim
 * that something arrived. The secret lives here, and so does the decision.
 */
const BATCH = 50;

/** Only what we read. Paddle sends a great deal more. */
type Payload = {
  data?: {
    id?: string;
    status?: string;
    customer_id?: string;
    current_billing_period?: { ends_at?: string | null } | null;
    scheduled_change?: { action?: string } | null;
    custom_data?: { company_id?: string } | null;
    items?: { price?: { billing_cycle?: { interval?: string } | null } | null }[] | null;
  } | null;
};

const PADDLE_STATUSES = ['active', 'canceled', 'past_due', 'paused', 'trialing'] as const;

function asPaddleStatus(raw: string | undefined): PaddleStatus | null {
  return PADDLE_STATUSES.includes(raw as PaddleStatus) ? (raw as PaddleStatus) : null;
}

export const applyBillingEvents: Task = async (_payload, helpers) => {
  const secret = (process.env.PADDLE_WEBHOOK_SECRET ?? '').trim();
  if (secret === '') {
    // Nothing to check against means nothing can be trusted, so nothing is
    // applied. Loud, because a live site in this state takes money and never
    // lets the carrier in.
    helpers.logger.error('billing: PADDLE_WEBHOOK_SECRET is not set, so no event can be applied');
    return;
  }

  const db = serviceDb();

  const { data: waiting, error } = await db
    .from('billing_events')
    .select('event_id, event_type, occurred_at, raw_body, signature, payload')
    .eq('applied', false)
    .order('occurred_at', { ascending: true })
    .limit(BATCH);

  if (error) throw new Error(`billing: the waiting events could not be read: ${error.message}`);
  if (waiting === null || waiting.length === 0) return;

  for (const event of waiting) {
    const verdict = verifyPaddleSignature(
      event.raw_body,
      event.signature,
      secret,
      // The event's own time, not now: Paddle retries for hours and the sweep
      // may pick an event up long after it was signed.
      new Date(event.occurred_at),
    );

    if (!verdict.ok) {
      // Stored but never acted on. Anybody with the anon key can post to the
      // letterbox; this is where that stops being interesting.
      await settle(db, event.event_id, `signature ${verdict.why}`);
      helpers.logger.error(`billing: ${event.event_id} is not signed by Paddle (${verdict.why})`);
      continue;
    }

    if (!weActOn(event.event_type)) {
      await settle(db, event.event_id, 'not an event we act on');
      continue;
    }

    const payload = event.payload as Payload;
    const subscription = payload.data ?? null;
    const paddleSubscriptionId = subscription?.id ?? null;

    if (paddleSubscriptionId === null) {
      await settle(db, event.event_id, 'no subscription id on the event');
      continue;
    }

    const status = asPaddleStatus(subscription?.status);
    if (status === null) {
      // A status we have never seen is not a reason to guess. Guessing here
      // either locks out a carrier who has paid or lets one work for free.
      await settle(db, event.event_id, `unknown status: ${subscription?.status ?? 'none'}`);
      helpers.logger.error(
        `billing: ${event.event_id} has a status this build does not know (${subscription?.status})`,
      );
      continue;
    }

    // Whose is it? The company id is put into Paddle's custom data when the
    // checkout opens, which is the only moment we are certain. After that the
    // subscription id is what identifies them, so an event for a carrier we
    // already know does not need the custom data at all.
    const companyId = await companyFor(db, paddleSubscriptionId, subscription?.custom_data?.company_id ?? null);

    if (companyId === null) {
      // Not an error: an event can arrive for a checkout that was abandoned,
      // or before the row it refers to exists. It stays unapplied so the next
      // run tries again.
      helpers.logger.info(`billing: ${event.event_id} does not name a carrier yet`);
      continue;
    }

    const truckLimit = truckLimitFor(await extraTrucksBilled(db, companyId));

    const { error: writeError } = await db
      .from('subscriptions')
      .update({
        provider: 'paddle',
        plan: 'starter',
        status: statusFrom(status),
        paddle_subscription_id: paddleSubscriptionId,
        paddle_customer_id: subscription?.customer_id ?? null,
        current_period_end: subscription?.current_billing_period?.ends_at ?? null,
        cancel_at_period_end: subscription?.scheduled_change?.action === 'cancel',
        billing_period: periodFrom(
          subscription?.items?.[0]?.price?.billing_cycle?.interval ?? null,
        ),
        truck_limit: truckLimit,
        ai_quota: aiQuotaFor(truckLimit),
      })
      .eq('company_id', companyId);

    if (writeError) {
      // Left unapplied on purpose, so the next run has another go. Better a
      // repeated write of the same facts than a carrier stuck on the old plan.
      helpers.logger.error(`billing: ${event.event_id} could not be applied: ${writeError.message}`);
      continue;
    }

    await settle(db, event.event_id, null, companyId, subscription?.customer_id ?? null);
    helpers.logger.info(`billing: ${event.event_type} applied for ${companyId}`);
  }
};

/** Mark an event dealt with, whether or not it changed anything. */
async function settle(
  db: ReturnType<typeof serviceDb>,
  eventId: string,
  note: string | null,
  companyId?: string,
  customerId?: string | null,
): Promise<void> {
  await db
    .from('billing_events')
    .update({
      applied: true,
      note: note ?? (companyId === undefined ? null : `applied for ${companyId}`),
      paddle_customer_id: customerId ?? null,
    })
    .eq('event_id', eventId);
}

/**
 * The carrier this subscription belongs to.
 *
 * The subscription id first, because after the first event it is the thing we
 * are sure of; the checkout's custom data second, for the first event, when it
 * is all we have.
 */
async function companyFor(
  db: ReturnType<typeof serviceDb>,
  paddleSubscriptionId: string,
  claimedCompanyId: string | null,
): Promise<string | null> {
  const { data: known } = await db
    .from('subscriptions')
    .select('company_id')
    .eq('paddle_subscription_id', paddleSubscriptionId)
    .maybeSingle();

  if (known !== null) return known.company_id;
  if (claimedCompanyId === null) return null;

  // Checked rather than trusted. The custom data came back from Paddle, so it
  // is only as good as what was sent — and a company id that names nothing is
  // a row we must not invent.
  const { data: company } = await db
    .from('subscriptions')
    .select('company_id')
    .eq('company_id', claimedCompanyId)
    .maybeSingle();

  return company?.company_id ?? null;
}

/** What Paddle is currently billing this carrier for, above the included five. */
async function extraTrucksBilled(
  db: ReturnType<typeof serviceDb>,
  companyId: string,
): Promise<number> {
  const { data } = await db
    .from('subscriptions')
    .select('billed_extra_trucks')
    .eq('company_id', companyId)
    .maybeSingle();

  return data?.billed_extra_trucks ?? 0;
}
