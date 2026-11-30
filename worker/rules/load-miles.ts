import type { Rule } from './types';

/**
 * A booked load with no miles on it.
 *
 * Miles decide what a per-mile driver is paid, what the fuel estimate says
 * and what IFTA files, so a load without them quietly costs the carrier
 * three different ways. Nobody wants to look them up by hand for every load.
 *
 * It is always a card, never automatic, and the figure says "about": until
 * phase 7b there is no routing server, and what is on offer is a straight
 * line stretched by how much a road usually wanders. That is close on a long
 * interstate lane and can be a tenth short on one that goes round a mountain
 * range, which is a decision for somebody who knows the lane.
 */
export const loadMilesRule: Rule = {
  key: 'load.booked.miles',
  needs: 'load_distance',
  handle: (event, facts) => {
    const distance = facts?.distance ?? null;
    if (distance?.loadId == null || distance.route === null) return [];

    // Already has miles on it: nothing to offer.
    if (distance.milesOnLoad !== null && distance.milesOnLoad > 0) return [];

    const number = distance.loadNumber === null ? 'This load' : `#${distance.loadNumber}`;

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: `${number} has no miles on it`,
        detail:
          `It is ${distance.route.words} between the stops`
          + (distance.route.by === 'stand-in'
            ? ', measured across the ground rather than along the road. Check it against the rate con.'
            : '.'),
        dedupeKey: `load.miles:${distance.loadId}`,
        subjectType: 'load',
        subjectId: distance.loadId,
        actionName: 'set_load_miles',
        actionParams: { loadId: distance.loadId, miles: distance.route.miles },
      },
    ];
  },
};
