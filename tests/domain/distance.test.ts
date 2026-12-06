import { describe, expect, it } from 'vitest';
import { estimateMiles, estimateTrip, roadFactor, straightLineMiles } from '@/domain/distance';

/**
 * Miles before there is a routing server.
 *
 * The check is against lanes whose real driving distance is known, so the
 * estimate can be held to the few percent it claims rather than to itself.
 */
const MEMPHIS = { lat: 35.1495, lng: -90.049 };
const ATLANTA = { lat: 33.749, lng: -84.388 };
const DALLAS = { lat: 32.7767, lng: -96.797 };
const DENVER = { lat: 39.7392, lng: -104.9903 };

describe('the line across the ground', () => {
  it('is the great-circle distance', () => {
    // Memphis to Atlanta is about 335 miles as the crow flies.
    expect(straightLineMiles(MEMPHIS, ATLANTA)).toBeGreaterThan(330);
    expect(straightLineMiles(MEMPHIS, ATLANTA)).toBeLessThan(340);
  });

  it('is nothing at all between a place and itself', () => {
    expect(straightLineMiles(MEMPHIS, MEMPHIS)).toBe(0);
  });

  it('is the same in both directions', () => {
    expect(straightLineMiles(DALLAS, DENVER)).toBeCloseTo(straightLineMiles(DENVER, DALLAS), 6);
  });
});

describe('how much further the road is', () => {
  it('stretches a short run more than a long one', () => {
    expect(roadFactor(20)).toBeGreaterThan(roadFactor(100));
    expect(roadFactor(100)).toBeGreaterThan(roadFactor(600));
  });
});

describe('an estimate for a real lane', () => {
  /** Memphis to Atlanta is about 385 road miles. */
  it('is within a few percent of the driving distance', () => {
    const estimate = estimateMiles(MEMPHIS, ATLANTA);

    expect(estimate.miles).toBeGreaterThan(370);
    expect(estimate.miles).toBeLessThan(410);
  });

  /**
   * Dallas to Denver is about 880 road miles and this says 780: eleven per
   * cent short, because I-25 goes round the mountains and a straight line
   * does not. It is here on purpose. One factor cannot be close on every
   * lane, and a figure that can be eleven per cent out is exactly why
   * nothing built on this is ever saved without somebody accepting it.
   */
  it('can be a tenth out on a lane that goes round something', () => {
    const estimate = estimateMiles(DALLAS, DENVER);

    expect(estimate.miles).toBeGreaterThan(700);
    expect(estimate.miles).toBeLessThan(900);
  });

  it('says "about", and rounds to where the precision actually is', () => {
    const estimate = estimateMiles(MEMPHIS, ATLANTA);

    expect(estimate.words).toMatch(/^about [\d,]+ miles$/);
    expect(estimate.miles % 10).toBe(0);
    expect(estimate.confidence).toBe('fair');
  });

  it('admits a short run is rough', () => {
    const nearby = estimateMiles(MEMPHIS, { lat: 35.4, lng: -90.3 });

    expect(nearby.confidence).toBe('rough');
    expect(nearby.words).toContain('short runs wander');
  });
});

describe('a trip with stops in the middle', () => {
  it('adds the legs up rather than measuring end to end', () => {
    const direct = estimateMiles(MEMPHIS, DENVER).miles;
    const roundabout = estimateTrip([MEMPHIS, ATLANTA, DENVER])?.miles ?? 0;

    expect(roundabout).toBeGreaterThan(direct);
  });

  it('is nothing at all with one stop or none', () => {
    expect(estimateTrip([MEMPHIS])).toBeNull();
    expect(estimateTrip([])).toBeNull();
  });
});
