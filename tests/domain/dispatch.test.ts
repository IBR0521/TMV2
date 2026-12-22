import { describe, expect, it } from 'vitest';
import {
  bestCandidate,
  distanceMiles,
  type DriverCandidate,
  rankCandidates, needsADriver, stillRunningInto, type BoardLoad, estimatedDeliveryAt } from '@/domain/dispatch';

/**
 * Who should take this load. The suggestion is only as good as it is
 * explainable, so every test here also checks what it says about itself.
 */
const DALLAS = { lat: 32.7767, lng: -96.797 };
const HOUSTON = { lat: 29.7604, lng: -95.3698 };
const ATLANTA = { lat: 33.749, lng: -84.388 };

function driver(over: Partial<DriverCandidate> = {}): DriverCandidate {
  return {
    driverId: 'd1',
    driverName: 'Ana Reyes',
    truckId: 't1',
    truckUnit: '117',
    free: true,
    lastDropAt: DALLAS,
    daysSinceHome: 2,
    ...over,
  };
}

describe('straight-line distance', () => {
  it('is about right between cities a dispatcher knows', () => {
    // Dallas to Houston is about 225 miles as the crow flies.
    expect(distanceMiles(DALLAS, HOUSTON)).toBeGreaterThan(200);
    expect(distanceMiles(DALLAS, HOUSTON)).toBeLessThan(250);
  });

  it('is zero for the same place, and symmetric', () => {
    expect(distanceMiles(DALLAS, DALLAS)).toBe(0);
    expect(distanceMiles(DALLAS, ATLANTA)).toBe(distanceMiles(ATLANTA, DALLAS));
  });
});

describe('ranking', () => {
  it('will not suggest a driver who is already busy', () => {
    const ranked = rankCandidates([driver({ free: false })], DALLAS);
    expect(ranked).toEqual([]);
  });

  // A truck is not optional: there is nothing to dispatch without one.
  it('will not suggest a driver or truck that is held: overdue service, expired papers', () => {
    const held = driver({ driverId: 'd2', driverName: 'Ray Kim', hold: 'DOT annual inspection overdue by 6 days' });
    const ranked = rankCandidates([held, driver({ lastDropAt: ATLANTA })], DALLAS);
    // The held one is right at the pickup and still not suggested.
    expect(ranked.map((entry) => entry.candidate.driverName)).toEqual(['Ana Reyes']);
  });

  it('will not suggest a driver with no truck', () => {
    expect(rankCandidates([driver({ truckId: null })], DALLAS)).toEqual([]);
  });

  it('prefers the driver who is closer to the pickup', () => {
    const near = driver({ driverId: 'near', driverName: 'Near', lastDropAt: DALLAS });
    const far = driver({ driverId: 'far', driverName: 'Far', lastDropAt: ATLANTA });

    const ranked = rankCandidates([far, near], DALLAS);

    expect(ranked[0]?.candidate.driverId).toBe('near');
    expect(ranked[0]?.because).toContain('already there');
    expect(ranked[1]?.because).toContain('mi away');
  });

  it('prefers the driver who has been out longer when they are equally close', () => {
    const fresh = driver({ driverId: 'fresh', driverName: 'Fresh', daysSinceHome: 1 });
    const weary = driver({ driverId: 'weary', driverName: 'Weary', daysSinceHome: 12 });

    const ranked = rankCandidates([fresh, weary], DALLAS);

    expect(ranked[0]?.candidate.driverId).toBe('weary');
    expect(ranked[0]?.because).toContain('due home');
  });

  // Not knowing where somebody is should not make them the best candidate,
  // and should not rule them out either.
  it('treats an unknown position as middling, and says so', () => {
    const unknown = driver({ driverId: 'unknown', driverName: 'Unknown', lastDropAt: null });
    const here = driver({ driverId: 'here', driverName: 'Here', lastDropAt: DALLAS });
    const miles = driver({ driverId: 'miles', driverName: 'Miles', lastDropAt: ATLANTA });

    const ranked = rankCandidates([unknown, here, miles], DALLAS);

    expect(ranked.map((row) => row.candidate.driverId)).toEqual(['here', 'unknown', 'miles']);
    expect(ranked[1]?.because).toContain('position unknown');
    expect(ranked[1]?.deadheadMiles).toBeNull();
  });

  it('copes with a load whose pickup has no coordinates yet', () => {
    const ranked = rankCandidates([driver()], null);

    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.deadheadMiles).toBeNull();
  });

  // The same facts must always suggest the same person: a dispatcher who
  // refreshes and sees a different name stops trusting the suggestion.
  it('breaks a tie the same way every time', () => {
    const a = driver({ driverId: 'a', driverName: 'Abbott' });
    const b = driver({ driverId: 'b', driverName: 'Baines' });

    expect(rankCandidates([a, b], DALLAS)[0]?.candidate.driverId).toBe('a');
    expect(rankCandidates([b, a], DALLAS)[0]?.candidate.driverId).toBe('a');
  });

  it('suggests nobody when nobody can take it', () => {
    expect(bestCandidate([driver({ free: false })], DALLAS)).toBeNull();
    expect(bestCandidate([], DALLAS)).toBeNull();
  });

  it('suggests the top of the ranking', () => {
    const best = bestCandidate([driver({ driverName: 'Only' })], DALLAS);
    expect(best?.candidate.driverName).toBe('Only');
    expect(best?.score).toBeGreaterThan(0);
  });
});

describe('what the week board must not lose', () => {
  const week = '2026-12-20T00:00:00Z';
  const load = (over: Partial<BoardLoad> = {}): BoardLoad => ({
    status: 'booked',
    driverId: null,
    firstPickupAt: '2026-12-18T14:00:00Z',
    lastDeliveryAt: null,
    ...over,
  });

  it('lists a booked load with no driver whatever its dates', () => {
    expect(needsADriver(load())).toBe(true);
    expect(needsADriver(load({ firstPickupAt: null }))).toBe(true);
  });

  it('does not list drafts, or loads that have a driver', () => {
    expect(needsADriver(load({ status: 'draft' }))).toBe(false);
    expect(needsADriver(load({ driverId: 'd1' }))).toBe(false);
  });

  it('keeps a load picked up last week, with no delivery time, on its truck', () => {
    expect(stillRunningInto(load({ status: 'dispatched', driverId: 'd1' }), week)).toBe(true);
  });

  it('lets go of a load delivered before the week, or one done or cancelled', () => {
    expect(stillRunningInto(load({ status: 'dispatched', lastDeliveryAt: '2026-12-19T10:00:00Z' }), week)).toBe(false);
    expect(stillRunningInto(load({ status: 'delivered' }), week)).toBe(false);
    expect(stillRunningInto(load({ status: 'cancelled' }), week)).toBe(false);
  });

  it('leaves a load starting this week to the dates themselves', () => {
    expect(stillRunningInto(load({ firstPickupAt: '2026-12-21T08:00:00Z' }), week)).toBe(false);
  });
});

describe('a load with no delivery date on the board', () => {
  it('ends a day per 550 miles after its pickup', () => {
    // #1000: picked up Dec 18, 2,201 miles: about five days.
    expect(estimatedDeliveryAt('2026-12-18T14:00:00.000Z', 2201)).toBe('2026-12-23T14:00:00.000Z');
    expect(estimatedDeliveryAt('2026-12-18T14:00:00.000Z', 300)).toBe('2026-12-19T14:00:00.000Z');
  });

  it('is the pickup day alone with no miles, and nothing with no pickup', () => {
    expect(estimatedDeliveryAt('2026-12-18T14:00:00.000Z', null)).toBe('2026-12-18T14:00:00.000Z');
    expect(estimatedDeliveryAt(null, 2201)).toBeNull();
  });
});
