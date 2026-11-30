import { describe, expect, it } from 'vitest';
import {
  EXTRA_TRUCK_CENTS,
  INCLUDED_TRUCKS,
  money,
  MONTHLY_CENTS,
  monthlyFor,
  perTruckCents,
  priceWords,
  yearlyFor,
} from '@/domain/pricing';

/**
 * The published price (docs/spec/spec.md, Decisions — Pricing model: "$99/month
 * includes 5 trucks, then $12 per extra truck; annual = 2 months free").
 *
 * Worth a test because four screens quote it and Paddle will be set up from
 * it: a figure that drifts by a dollar is a refund and an apology.
 */
describe('what a fleet costs', () => {
  it('matches the published price at the sizes the site shows', () => {
    expect(monthlyFor(5)).toBe(9_900);
    expect(monthlyFor(8)).toBe(9_900 + 3 * 1_200);
    expect(monthlyFor(20)).toBe(9_900 + 15 * 1_200);
    expect(monthlyFor(50)).toBe(9_900 + 45 * 1_200);
  });

  it('does not charge for trucks the base plan already covers', () => {
    expect(monthlyFor(1)).toBe(MONTHLY_CENTS);
    expect(monthlyFor(INCLUDED_TRUCKS)).toBe(MONTHLY_CENTS);
    expect(monthlyFor(INCLUDED_TRUCKS + 1)).toBe(MONTHLY_CENTS + EXTRA_TRUCK_CENTS);
    expect(monthlyFor(0)).toBe(MONTHLY_CENTS);
  });

  it('gives two months free on a year', () => {
    expect(yearlyFor(5)).toBe(9_900 * 10);
    expect(yearlyFor(20)).toBe(monthlyFor(20) * 10);
  });

  it('works out what a truck costs, which is how a carrier compares software', () => {
    // Five trucks on the base plan: $19.80 each.
    expect(perTruckCents(5)).toBe(1_980);
    // Twenty: $138.00 over twenty trucks, so it gets cheaper as the fleet grows.
    expect(perTruckCents(20)).toBe(Math.round(27_900 / 20));
    expect(perTruckCents(20)).toBeLessThan(perTruckCents(5));
  });
});

describe('how it is written', () => {
  it('leaves the cents off a round figure', () => {
    expect(money(9_900)).toBe('$99');
    expect(money(1_200)).toBe('$12');
    expect(money(1_980)).toBe('$19.80');
  });

  it('says the whole price in one line', () => {
    expect(priceWords()).toBe('$99 a month for 5 trucks, then $12 a truck');
  });
});
