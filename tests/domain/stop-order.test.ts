import { describe, expect, it } from 'vitest';
import { isNewOrder, moveStop, placeNewStop } from '@/domain/stop-order';

const d = (id: string) => ({ id, type: 'delivery' as const });
const p = (id: string) => ({ id, type: 'pickup' as const });

describe('placeNewStop', () => {
  it('puts a pickup added after the deliveries in front of them', () => {
    expect(placeNewStop([d('d1'), d('d2'), d('d3'), p('new')], 'new')).toEqual(['new', 'd1', 'd2', 'd3']);
  });

  it('puts a second pickup after the first, still before the deliveries', () => {
    expect(placeNewStop([p('p1'), d('d1'), p('new')], 'new')).toEqual(['p1', 'new', 'd1']);
  });

  it('puts a delivery on the end', () => {
    expect(placeNewStop([p('p1'), d('d1'), d('new')], 'new')).toEqual(['p1', 'd1', 'new']);
  });

  it('leaves a lone stop alone', () => {
    expect(placeNewStop([p('new')], 'new')).toEqual(['new']);
  });
});

describe('moveStop', () => {
  it('swaps with the neighbour', () => {
    expect(moveStop(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveStop(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b']);
  });

  it('does nothing at the ends or for a stop it does not know', () => {
    expect(moveStop(['a', 'b'], 'a', 'up')).toEqual(['a', 'b']);
    expect(moveStop(['a', 'b'], 'b', 'down')).toEqual(['a', 'b']);
    expect(moveStop(['a', 'b'], 'x', 'up')).toEqual(['a', 'b']);
  });
});

describe('isNewOrder', () => {
  it('tells a change from none', () => {
    expect(isNewOrder(['a', 'b'], ['a', 'b'])).toBe(false);
    expect(isNewOrder(['a', 'b'], ['b', 'a'])).toBe(true);
  });
});
