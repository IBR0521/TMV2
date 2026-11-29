import { describe, expect, it } from 'vitest';
import { defaultModeFor, rulesForEvent } from '@/domain/automation';
import { stopDepartedInTransitRule } from '../../worker/rules/stop-departed-in-transit';
import type { AutoAction, WorkerEvent } from '../../worker/rules/types';

/**
 * The first automatic action in TruckMates: the truck left the pickup, so the
 * load is on the road.
 *
 * It is a fact and not a judgement, which is why it is allowed to be
 * automatic. Everything here is about the three ways it must stay quiet.
 */
const event: WorkerEvent = {
  id: '00000000-0000-0000-0000-0000000000e9',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'stop.departed',
  subjectType: 'load_stop',
  subjectId: '00000000-0000-0000-0000-0000000000s1',
  payload: {},
  occurredAt: '2026-11-29T15:00:00Z',
};

const facts = (over: Record<string, unknown> = {}) => ({
  dwell: {
    dwell: null,
    loadId: '00000000-0000-0000-0000-0000000000l1',
    loadNumber: '1041',
    facilityName: 'Memphis Rail Yard',
    freeMinutes: 120,
    loadStatus: 'dispatched',
    isFirstPickup: true,
    ...over,
  },
});

const autos = (facts: Parameters<typeof stopDepartedInTransitRule.handle>[1]): AutoAction[] =>
  stopDepartedInTransitRule
    .handle(event, facts)
    .filter((action): action is AutoAction => action.kind === 'auto');

describe('leaving the first pickup', () => {
  it('moves the load to in transit, by itself', () => {
    const [action] = autos(facts());

    expect(action?.actionName).toBe('move_load');
    expect(action?.actionParams).toEqual({
      loadId: '00000000-0000-0000-0000-0000000000l1',
      to: 'in_transit',
    });
    expect(action?.audit).toBe('load.in_transit');
  });

  // CLAUDE.md rule 4: an auto action stores what is needed to undo it.
  it('carries what is needed to put it back', () => {
    const [action] = autos(facts());

    expect(action?.undo).toEqual({
      actionName: 'move_load',
      loadId: '00000000-0000-0000-0000-0000000000l1',
      to: 'dispatched',
    });
  });

  it('offers the same thing as a card, for a carrier who wants to decide', () => {
    const [action] = autos(facts());

    expect(action?.asCard?.title).toBe('#1041 has left Memphis Rail Yard');
    expect(action?.asCard?.actionName).toBe('move_load_in_transit');
    expect(action?.asCard?.dedupeKey).toContain('00000000-0000-0000-0000-0000000000l1');
  });
});

describe('when it stays quiet', () => {
  // A load with two pickups was already in transit when it left the second.
  it('ignores a departure that is not the first pickup', () => {
    expect(autos(facts({ isFirstPickup: false }))).toEqual([]);
  });

  it('ignores a load that is not out with a driver', () => {
    expect(autos(facts({ loadStatus: 'in_transit' }))).toEqual([]);
    expect(autos(facts({ loadStatus: 'booked' }))).toEqual([]);
    expect(autos(facts({ loadStatus: 'delivered' }))).toEqual([]);
  });

  it('ignores a stop it was told nothing about', () => {
    expect(autos({})).toEqual([]);
    expect(autos(facts({ loadId: null }))).toEqual([]);
  });
});

describe('the catalogue', () => {
  it('lists it against the event, running automatically', () => {
    const keys = rulesForEvent('stop.departed').map((rule) => rule.key);

    expect(keys).toContain('stop.departed.in_transit');
    // And beside the detention rule, which is a judgement and stays a card.
    expect(keys).toContain('stop.departed.detention');
    expect(defaultModeFor('stop.departed.in_transit')).toBe('auto');
    expect(defaultModeFor('stop.departed.detention')).toBe('suggest');
  });
});
