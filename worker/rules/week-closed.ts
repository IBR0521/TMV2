import type { Rule } from './types';

/**
 * The Monday card: the week's pay is drafted and waiting.
 *
 * docs/spec/flows.md, flow 4, step 2: "8 settlements ready, $14,230 total, 2
 * need a look." One click opens Settlements with the exceptions on top.
 *
 * A card, never automatic. Drafting pay costs nobody anything and happens on
 * its own; approving it is money leaving a bank account on somebody's say-so,
 * and that stays a decision a person makes on purpose (CLAUDE.md rule 4).
 */
export const weekClosedRule: Rule = {
  key: 'week.closed.approve',
  handle: (event) => {
    const payload = event.payload;

    const settlements = typeof payload.settlements === 'number' ? payload.settlements : 0;
    if (settlements === 0) return [];

    const totalNetCents = typeof payload.totalNetCents === 'number' ? payload.totalNetCents : 0;
    const needALook = typeof payload.needALook === 'number' ? payload.needALook : 0;
    const periodLabel = typeof payload.periodLabel === 'string' ? payload.periodLabel : 'last week';
    const dedupeKey =
      typeof payload.dedupeKey === 'string'
        ? payload.dedupeKey
        : `week.closed:${event.companyId}:${periodLabel}`;

    const money = `$${(totalNetCents / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

    const look =
      needALook === 0
        ? 'Nothing needs a look.'
        : `${needALook} ${needALook === 1 ? 'needs' : 'need'} a look.`;

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: `${settlements} ${settlements === 1 ? 'settlement is' : 'settlements are'} ready for ${periodLabel}`,
        detail: `${money} in all. ${look} Nothing is paid until you approve it.`,
        dedupeKey,
        subjectType: 'company',
        subjectId: event.companyId,
        // Opening the screen is the action: approving eight people's pay is
        // not something to do by clicking Accept on a card.
        actionName: 'open_settlements',
        actionParams: {
          periodStart: typeof payload.periodStart === 'string' ? payload.periodStart : null,
        },
      },
    ];
  },
};
