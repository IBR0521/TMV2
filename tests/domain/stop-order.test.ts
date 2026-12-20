import { describe, expect, it } from 'vitest';
import { canMove, isNewOrder, moveStop, pickupsFirst } from '@/domain/stop-order';

const p = (id: string) => ({ id, type: 'pickup' as const });
const d = (id: string) => ({ id, type: 'delivery' as const });

describe('pickups first, always', () => {
  it('puts a pickup read last on the document at the top', () => {
    // The BHK load: twelve Costco deliveries, then the pickup, then one more.
    const stops = [...Array.from({ length: 12 }, (_, i) => d(`d${i + 1}`)), p('pick'), d('d13')];
    expect(pickupsFirst(stops)).toEqual([
      'pick',
      ...Array.from({ length: 12 }, (_, i) => `d${i + 1}`),
      'd13',
    ]);
  });

  it('keeps the order within the pickups and within the deliveries', () => {
    expect(pickupsFirst([d('d1'), p('p1'), d('d2'), p('p2')])).toEqual(['p1', 'p2', 'd1', 'd2']);
  });

  it('leaves a load already in order alone', () => {
    expect(pickupsFirst([p('p1'), d('d1'), d('d2')])).toEqual(['p1', 'd1', 'd2']);
  });

  it('puts a new pickup under the pickups already there, above every delivery', () => {
    expect(pickupsFirst([p('p1'), d('d1'), p('new')])).toEqual(['p1', 'new', 'd1']);
  });

  it('puts a new delivery on the end', () => {
    expect(pickupsFirst([p('p1'), d('d1'), d('new')])).toEqual(['p1', 'd1', 'new']);
  });
});

describe('moving a stop up or down', () => {
  const load = [p('p1'), p('p2'), d('d1'), d('d2')];

  it('swaps it with its neighbour of the same kind', () => {
    expect(moveStop(load, 'p2', 'up')).toEqual(['p2', 'p1', 'd1', 'd2']);
    expect(moveStop(load, 'd1', 'down')).toEqual(['p1', 'p2', 'd2', 'd1']);
  });

  it('never takes a delivery above a pickup, or a pickup below a delivery', () => {
    expect(canMove(load, 'd1', 'up')).toBe(false);
    expect(canMove(load, 'p2', 'down')).toBe(false);
    expect(moveStop(load, 'd1', 'up')).toEqual(['p1', 'p2', 'd1', 'd2']);
    expect(moveStop(load, 'p2', 'down')).toEqual(['p1', 'p2', 'd1', 'd2']);
  });

  it('does nothing at either end, or for a stop that is not there', () => {
    expect(canMove(load, 'p1', 'up')).toBe(false);
    expect(canMove(load, 'd2', 'down')).toBe(false);
    expect(moveStop(load, 'x', 'up')).toEqual(['p1', 'p2', 'd1', 'd2']);
  });
});

describe('isNewOrder', () => {
  it('is false for the same order and true for any change', () => {
    expect(isNewOrder(['a', 'b'], ['a', 'b'])).toBe(false);
    expect(isNewOrder(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(isNewOrder(['a'], ['a', 'b'])).toBe(true);
  });
});
