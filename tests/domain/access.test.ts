import { describe, expect, it } from 'vitest';
import { accessOf, GRACE_DAYS, graceLeft, TRIAL_WARNING_DAYS } from '@/domain/trial';

/**
 * Who may still write, and what the banner says.
 *
 * docs/build-plan.md, phase 8 item 11: "Trial, grace banner and read-only
 * mode". The dates are stated here rather than read from a clock, so the day
 * a carrier loses their dispatch board is a thing this file decides and not
 * an accident of when the test ran.
 */
const NOW = new Date('2026-12-01T12:00:00Z');
const inDays = (days: number): string =>
  new Date(NOW.getTime() + days * 86_400_000).toISOString();

describe('a paid account', () => {
  it('is left alone', () => {
    const access = accessOf(
      { status: 'active', trialEndsAt: null, currentPeriodEnd: inDays(20) },
      NOW,
    );

    expect(access.state).toBe('active');
    expect(access.canWrite).toBe(true);
    expect(access.banner).toBeNull();
  });
});

describe('a trial', () => {
  it('says nothing at all while there is time', () => {
    const access = accessOf(
      { status: 'trialing', trialEndsAt: inDays(12), currentPeriodEnd: null },
      NOW,
    );

    expect(access.state).toBe('trialing');
    expect(access.canWrite).toBe(true);
    expect(access.daysLeft).toBe(12);
    expect(access.banner).toBeNull();
  });

  it('speaks up a week out, quietly', () => {
    const access = accessOf(
      { status: 'trialing', trialEndsAt: inDays(TRIAL_WARNING_DAYS), currentPeriodEnd: null },
      NOW,
    );

    expect(access.banner?.tone).toBe('info');
    expect(access.banner?.words).toContain('In 7 days');
    expect(access.canWrite).toBe(true);
  });

  it('turns orange in the last three days', () => {
    const access = accessOf(
      { status: 'trialing', trialEndsAt: inDays(2), currentPeriodEnd: null },
      NOW,
    );

    expect(access.banner?.tone).toBe('warning');
    expect(access.canWrite).toBe(true);
  });

  it('says tomorrow rather than in 1 days', () => {
    const access = accessOf(
      { status: 'trialing', trialEndsAt: inDays(0.5), currentPeriodEnd: null },
      NOW,
    );

    expect(access.daysLeft).toBe(1);
    expect(access.banner?.words.startsWith('Tomorrow')).toBe(true);
  });

  it('goes read-only when it runs out, and says the data is still there', () => {
    const access = accessOf(
      { status: 'trialing', trialEndsAt: inDays(-1), currentPeriodEnd: null },
      NOW,
    );

    expect(access.state).toBe('locked');
    expect(access.canWrite).toBe(false);
    expect(access.banner?.label).toBe('Trial ended');
    expect(access.banner?.words).toContain('exportable');
  });
});

describe('a payment that failed', () => {
  it('carries the carrier for a week rather than taking the board away', () => {
    const access = accessOf(
      { status: 'past_due', trialEndsAt: null, currentPeriodEnd: inDays(-2) },
      NOW,
    );

    expect(access.state).toBe('grace');
    expect(access.canWrite).toBe(true);
    expect(access.daysLeft).toBe(GRACE_DAYS - 2);
    expect(access.banner?.words).toContain('5 days');
  });

  it('goes read-only once the week is gone', () => {
    const access = accessOf(
      { status: 'past_due', trialEndsAt: null, currentPeriodEnd: inDays(-(GRACE_DAYS + 1)) },
      NOW,
    );

    expect(access.state).toBe('locked');
    expect(access.canWrite).toBe(false);
    expect(access.banner?.label).toBe('Payment failed');
  });

  it('gives the whole week when the period has not ended yet', () => {
    const access = accessOf(
      { status: 'past_due', trialEndsAt: null, currentPeriodEnd: inDays(3) },
      NOW,
    );

    expect(access.daysLeft).toBe(GRACE_DAYS);
  });

  it('does not lock anybody out over a date we failed to record', () => {
    expect(graceLeft(null, NOW)).toBe(GRACE_DAYS);
    expect(graceLeft('not a date', NOW)).toBe(GRACE_DAYS);

    const access = accessOf(
      { status: 'past_due', trialEndsAt: null, currentPeriodEnd: null },
      NOW,
    );
    expect(access.canWrite).toBe(true);
  });
});

describe('a subscription that ended', () => {
  it('is read-only, and says the data is still there', () => {
    const access = accessOf(
      { status: 'cancelled', trialEndsAt: null, currentPeriodEnd: inDays(-40) },
      NOW,
    );

    expect(access.state).toBe('locked');
    expect(access.canWrite).toBe(false);
    expect(access.banner?.words).toContain('exportable');
  });
});

/**
 * While paying is not switched on, no banner may send a carrier to a plan
 * they cannot pick. The first carriers were heading for exactly that: a
 * 14-day trial, then "Pick a plan in Settings" beside a button that was off.
 */
describe('a free period ending before paying is switched on', () => {
  it('sends the carrier to us, never to a plan', () => {
    for (const trialEndsAt of [inDays(5), inDays(0)]) {
      for (const founding of [false, true]) {
        const access = accessOf({ status: 'trialing', founding, trialEndsAt, currentPeriodEnd: null }, NOW);
        expect(access.banner?.words).toMatch(/write to us/i);
        expect(access.banner?.words).not.toMatch(/pick a plan/i);
      }
    }
  });

  it('names a founding carrier\'s six months, and keeps the same read-only rules', () => {
    const ended = accessOf({ status: 'trialing', founding: true, trialEndsAt: inDays(0), currentPeriodEnd: null }, NOW);
    expect(ended.state).toBe('locked');
    expect(ended.canWrite).toBe(false);
    expect(ended.banner?.label).toBe('Free period ended');
    expect(ended.banner?.words).toMatch(/^Your six free months have ended, so TruckMates is read-only/);
    expect(ended.banner?.words).toContain('exportable');

    const running = accessOf({ status: 'trialing', founding: true, trialEndsAt: inDays(150), currentPeriodEnd: null }, NOW);
    expect(running.canWrite).toBe(true);
    expect(running.banner).toBeNull();
  });
});
