import { describe, expect, it } from 'vitest';
import {
  aiQuotaFor,
  extraTrucksFor,
  periodFrom,
  quantityChange,
  statusFrom,
  truckLimitFor,
  weActOn,
} from '@/domain/billing';
import { AI_READS_PER_TRUCK, INCLUDED_TRUCKS } from '@/domain/pricing';

describe('what Paddle calls a status, in our words', () => {
  it('passes the three that mean the same thing', () => {
    expect(statusFrom('trialing')).toBe('trialing');
    expect(statusFrom('active')).toBe('active');
    expect(statusFrom('past_due')).toBe('past_due');
  });

  it('treats a pause as an ending, not as a failed payment', () => {
    // Both end read-only, but past_due tells the carrier we could not take
    // their money, and for a pause they asked for that is a lie.
    expect(statusFrom('paused')).toBe('cancelled');
    expect(statusFrom('canceled')).toBe('cancelled');
  });
});

describe('the events we act on', () => {
  it('covers the whole life of a subscription', () => {
    expect(weActOn('subscription.created')).toBe(true);
    expect(weActOn('subscription.updated')).toBe(true);
    expect(weActOn('subscription.canceled')).toBe(true);
  });

  it('ignores everything else Paddle sends', () => {
    // Written down, never acted on. Acting on an event nobody thought about
    // is how a paying carrier gets locked out by a notification.
    expect(weActOn('transaction.completed')).toBe(false);
    expect(weActOn('address.updated')).toBe(false);
    expect(weActOn('price.updated')).toBe(false);
    expect(weActOn('')).toBe(false);
  });
});

describe('trucks', () => {
  it('bills nothing extra up to the included five', () => {
    expect(extraTrucksFor(0)).toBe(0);
    expect(extraTrucksFor(4)).toBe(0);
    expect(extraTrucksFor(INCLUDED_TRUCKS)).toBe(0);
  });

  it('bills each one after that', () => {
    expect(extraTrucksFor(6)).toBe(1);
    expect(extraTrucksFor(12)).toBe(7);
  });

  it('never goes negative for a small fleet', () => {
    // A carrier with four trucks is not billed minus one.
    expect(extraTrucksFor(1)).toBe(0);
    expect(truckLimitFor(0)).toBe(INCLUDED_TRUCKS);
  });

  it('reads the limit back out again', () => {
    expect(truckLimitFor(extraTrucksFor(9))).toBe(9);
    expect(truckLimitFor(extraTrucksFor(3))).toBe(INCLUDED_TRUCKS);
  });

  it('lets the quota follow the trucks', () => {
    expect(aiQuotaFor(INCLUDED_TRUCKS)).toBe(INCLUDED_TRUCKS * AI_READS_PER_TRUCK);
    expect(aiQuotaFor(10)).toBe(10 * AI_READS_PER_TRUCK);
  });
});

describe('when the worker moves the quantity', () => {
  it('leaves Paddle alone when the two agree', () => {
    // Every call is a write somebody pays for and a proration line on the
    // carrier's next invoice.
    expect(quantityChange(5, 0)).toBeNull();
    expect(quantityChange(8, 3)).toBeNull();
  });

  it('raises it when a truck is added', () => {
    expect(quantityChange(6, 0)).toBe(1);
  });

  it('lowers it when one is archived', () => {
    expect(quantityChange(5, 3)).toBe(0);
  });
});

describe('the billing period', () => {
  it('reads the interval Paddle sends', () => {
    expect(periodFrom('month')).toBe('monthly');
    expect(periodFrom('year')).toBe('yearly');
  });

  it('says nothing when there is nothing to read', () => {
    expect(periodFrom(null)).toBeNull();
    expect(periodFrom(undefined)).toBeNull();
    expect(periodFrom('week')).toBeNull();
  });
});
