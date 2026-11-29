import type { Rule } from './types';

/**
 * The truck has left the place it loaded at, so the load is on the road.
 *
 * docs/spec/spec.md, Event catalog — stop.departed: "first pickup moves the
 * load to in transit. Auto: status."
 *
 * This is the first automatic action in TruckMates, and it is a good one to be
 * first: it is a fact, not a judgement. The truck either left the pickup or it
 * did not, and a dispatcher looking at the board wants to see the load moving
 * without having to tell the software what it already knows.
 *
 * Only the first pickup counts. A load with two pickups is not "in transit"
 * when it leaves the second one — it already was.
 *
 * A carrier who would rather move loads along themselves sets this rule to
 * suggest, and gets the card instead. Nothing else changes, because the card
 * and the automatic move run the same service in the end.
 */
export const stopDepartedInTransitRule: Rule = {
  key: 'stop.departed.in_transit',
  needs: 'stop_dwell',
  handle: (_event, facts) => {
    const stop = facts?.dwell ?? null;
    if (stop === null || stop.loadId === null) return [];
    if (!stop.isFirstPickup) return [];

    // Only from dispatched. A load already in transit has nothing to do, and
    // one still merely booked has no driver, so a departure from it is a
    // correction being typed in rather than a truck pulling out of a yard.
    if (stop.loadStatus !== 'dispatched') return [];

    const where = stop.facilityName ?? 'the pickup';
    const number = stop.loadNumber === null ? 'A load' : `#${stop.loadNumber}`;

    return [
      {
        kind: 'auto',
        actionName: 'move_load',
        actionParams: { loadId: stop.loadId, to: 'in_transit' },
        audit: 'load.in_transit',
        subjectType: 'load',
        subjectId: stop.loadId,
        // Putting it back is putting the status back; the departure itself is
        // a driver's fact and is not ours to undo.
        undo: { actionName: 'move_load', loadId: stop.loadId, to: 'dispatched' },
        asCard: {
          title: `${number} has left ${where}`,
          detail: 'Accepting marks it in transit.',
          dedupeKey: `stop.departed.in_transit:${stop.loadId}`,
          actionName: 'move_load_in_transit',
          actionParams: { loadId: stop.loadId },
        },
      },
    ];
  },
};
