/**
 * What Paddle tells us, turned into what the subscriptions table holds.
 *
 * Pure: no database, no network, no clock. The webhook is the only thing that
 * writes that table (CLAUDE.md rule 6), so this is where the decisions live
 * and the route is left with nothing to think about.
 */
import { AI_READS_PER_TRUCK, INCLUDED_TRUCKS } from './pricing';

/** Paddle's own subscription statuses. */
export type PaddleStatus = 'active' | 'canceled' | 'past_due' | 'paused' | 'trialing';

/** Ours, from supabase/migrations — the enum the app reads everywhere. */
export type PlanStatus = 'trialing' | 'active' | 'past_due' | 'cancelled';

/**
 * The event types we act on. Everything else Paddle sends is written down and
 * ignored: we are told about transactions, adjustments, addresses and price
 * changes, and acting on an event we have not thought about is how a carrier
 * ends up locked out by a notification nobody meant to handle.
 */
export const ACTED_ON: readonly string[] = [
  'subscription.created',
  'subscription.activated',
  'subscription.updated',
  'subscription.canceled',
  'subscription.paused',
  'subscription.resumed',
  'subscription.past_due',
];

export function weActOn(eventType: string): boolean {
  return ACTED_ON.includes(eventType);
}

/**
 * Paddle's status in our words.
 *
 * `paused` becomes cancelled rather than past_due on purpose. Both end in a
 * read-only account, but past_due tells the carrier we could not take their
 * payment, and for a pause that is simply untrue — they asked for it. The
 * "subscription ended" wording is the honest one.
 */
export function statusFrom(status: PaddleStatus): PlanStatus {
  switch (status) {
    case 'trialing':
      return 'trialing';
    case 'active':
      return 'active';
    case 'past_due':
      return 'past_due';
    case 'canceled':
    case 'paused':
      return 'cancelled';
  }
}

/** monthly or yearly, from Paddle's billing interval. */
export function periodFrom(unit: string | null | undefined): 'monthly' | 'yearly' | null {
  if (unit === 'month') return 'monthly';
  if (unit === 'year') return 'yearly';
  return null;
}

// ---------------------------------------------------------------------------
// Trucks
// ---------------------------------------------------------------------------

/**
 * How many trucks are billed on top of the five the base price covers.
 *
 * Counted on active trucks only, which is what the pricing page promises and
 * what the Plan screen shows: "set a parked truck inactive and it stops
 * counting". A carrier with four trucks is not billed minus one.
 */
export function extraTrucksFor(activeTrucks: number): number {
  return Math.max(0, Math.ceil(activeTrucks) - INCLUDED_TRUCKS);
}

/** What the plan covers once Paddle is billing for `extraTrucks` of them. */
export function truckLimitFor(extraTrucks: number): number {
  return INCLUDED_TRUCKS + Math.max(0, Math.floor(extraTrucks));
}

/** Document reads a month, which follow the trucks rather than the plan name. */
export function aiQuotaFor(truckLimit: number): number {
  return Math.max(1, Math.floor(truckLimit)) * AI_READS_PER_TRUCK;
}

/**
 * Whether the worker should move Paddle's extra-truck quantity, and to what.
 *
 * null means leave it alone. Every change here is a write somebody pays for
 * and a proration line on the carrier's next invoice, so the worker only calls
 * Paddle when the two genuinely disagree — not once per run, and not because
 * a truck was renamed.
 */
export function quantityChange(
  activeTrucks: number,
  billedExtraTrucks: number,
): number | null {
  const wanted = extraTrucksFor(activeTrucks);
  return wanted === billedExtraTrucks ? null : wanted;
}
