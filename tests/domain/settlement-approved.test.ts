import { describe, expect, it } from 'vitest';
import { defaultModeFor } from '@/domain/automation';
import { settlementApprovedRule } from '../../worker/rules/week-closed';
import type { NotifyAction, WorkerEvent } from '../../worker/rules/types';

/**
 * What a driver is told when their pay is approved.
 *
 * The trigger writes the whole settlement row into the event payload, so the
 * rule reads it straight off and fetches nothing. What matters here is the
 * wording: a driver reads this on a phone at a truck stop and should not have
 * to open anything to know what it says.
 */
const event = (payload: Record<string, unknown>): WorkerEvent => ({
  id: '00000000-0000-0000-0000-0000000000e9',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'settlement.approved',
  subjectType: 'settlement',
  subjectId: '00000000-0000-0000-0000-0000000000s1',
  payload,
  occurredAt: '2026-11-30T07:00:00Z',
});

const settlement = {
  driver_id: '00000000-0000-0000-0000-0000000000dr',
  net_cents: 55_500,
  period_start: '2026-11-16',
  period_end: '2026-11-22',
};

const notifies = (payload: Record<string, unknown>): NotifyAction[] =>
  settlementApprovedRule
    .handle(event(payload))
    .filter((action): action is NotifyAction => action.kind === 'notify');

describe('a settlement approved', () => {
  it('tells the driver the week and the figure, and nothing else', () => {
    const [notice] = notifies(settlement);

    expect(notice?.driverId).toBe(settlement.driver_id);
    expect(notice?.title).toBe('Your pay is ready');
    expect(notice?.body).toBe('Nov 16 – Nov 22. $555.00.');
    expect(notice?.href).toBe('/d/pay');
  });

  it('says to look when the week paid nothing, rather than sending "$0.00"', () => {
    const [notice] = notifies({ ...settlement, net_cents: 0 });

    expect(notice?.body).toContain('Nothing to pay this week');
  });

  it('leaves one notification on the phone however often it is approved', () => {
    const [first] = notifies(settlement);
    const [again] = notifies({ ...settlement, net_cents: 60_000 });

    expect(first?.tag).toBe(again?.tag);
  });

  it('says nothing at all without a driver on it', () => {
    expect(notifies({ ...settlement, driver_id: null })).toEqual([]);
  });

  it('is automatic by default: nobody in the office has anything to do', () => {
    expect(defaultModeFor('settlement.approved.tell_driver')).toBe('auto');
  });
});
