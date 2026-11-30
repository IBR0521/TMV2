import type { Rule } from './types';

/**
 * A quarter that has ended: the IFTA return is waiting to be looked at.
 *
 * docs/spec/spec.md, Event catalog — quarter.closed: "IFTA draft generated.
 * Suggest: review and export."
 *
 * A card, never automatic. A return is a tax filing: TruckMates works it out
 * and hands it over, and a person reads it before it goes anywhere near a
 * state portal.
 */
export const quarterClosedRule: Rule = {
  key: 'quarter.closed.draft',
  handle: (event) => {
    const label = typeof event.payload.label === 'string' ? event.payload.label : 'last quarter';
    const year = typeof event.payload.year === 'number' ? event.payload.year : null;
    const quarter = typeof event.payload.quarter === 'number' ? event.payload.quarter : null;

    if (year === null || quarter === null) return [];

    const dedupeKey =
      typeof event.payload.dedupeKey === 'string'
        ? event.payload.dedupeKey
        : `quarter.closed:${event.companyId}:${year}-${quarter}`;

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: `${label} has ended — the IFTA return is ready to look at`,
        detail:
          'Miles by state and gallons by state, worked out from the loads and the fuel. '
          + 'Nothing is filed by TruckMates.',
        dedupeKey,
        subjectType: 'company',
        subjectId: event.companyId,
        actionName: 'open_ifta',
        actionParams: { year, quarter },
      },
    ];
  },
};
