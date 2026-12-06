import { periodWords } from '../../src/domain/pay';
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
        // Short enough to read in a glance down the inbox. "Nothing is paid
        // until you approve it" is reassurance that belongs on the screen
        // this card opens, not in a row somebody is scanning.
        detail: `${money} in all. ${look}`,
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

/**
 * A settlement approved: the driver hears about it.
 *
 * docs/build-plan.md, phase 6 step 7. Everything this needs is on the event —
 * the trigger writes the whole settlement row into the payload — so the rule
 * fetches nothing and costs nothing.
 *
 * It is a notification, not a card: nobody in the office has anything to do
 * about it, and the driver has only to look. It leads to the screen rather
 * than straight to a PDF, because the statement is filed against the
 * settlement a moment after the approval and a link could be a second early.
 */
export const settlementApprovedRule: Rule = {
  key: 'settlement.approved.tell_driver',
  handle: (event) => {
    const payload = event.payload;

    const driverId = typeof payload.driver_id === 'string' ? payload.driver_id : null;
    if (driverId === null) return [];

    const net = typeof payload.net_cents === 'number' ? payload.net_cents : 0;
    const start = typeof payload.period_start === 'string' ? payload.period_start : null;
    const end = typeof payload.period_end === 'string' ? payload.period_end : null;

    const money = `$${(net / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

    const when = start === null || end === null ? 'last week' : periodWords(start, end);

    return [
      {
        kind: 'notify',
        driverId,
        title: 'Your pay is ready',
        body:
          net === 0
            ? `${when}. Nothing to pay this week — open it to see why.`
            : `${when}. ${money}.`,
        href: '/d/pay',
        // One per settlement: approving, voiding and approving again should
        // leave one notification on the phone, not three.
        tag: `settlement:${event.subjectId ?? when}`,
      },
    ];
  },
};
