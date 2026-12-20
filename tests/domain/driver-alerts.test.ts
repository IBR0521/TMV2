import { describe, expect, it } from 'vitest';
import { defaultModeFor, rulesForEvent } from '@/domain/automation';
import { loadDispatchedAlertRule, stopRescheduledAlertRule } from '../../worker/rules/driver-alerts';
import type { NotifyAction, RuleFacts, WorkerEvent } from '../../worker/rules/types';

/**
 * What a driver is told without having to look. A notification they have to
 * open the app to understand is one that interrupted them twice, so most of
 * what is tested here is the wording of the body.
 */
const event = (type: string): WorkerEvent => ({
  id: '00000000-0000-0000-0000-0000000000e7',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type,
  subjectType: type === 'load.dispatched' ? 'load' : 'load_stop',
  subjectId: '00000000-0000-0000-0000-0000000000x1',
  payload: {},
  occurredAt: '2026-11-29T18:00:00Z',
});

const facts = (over: Record<string, unknown> = {}): RuleFacts => ({
  alert: {
    driverId: '00000000-0000-0000-0000-0000000000dr',
    loadId: '00000000-0000-0000-0000-0000000000l1',
    loadNumber: '1041',
    loadStatus: 'dispatched',
    stop: { name: 'Memphis Rail Yard', apptStart: '2026-12-01T08:00', seq: 1 },
    ...over,
  },
});

const notices = (rule: typeof loadDispatchedAlertRule, type: string, given: RuleFacts) =>
  rule.handle(event(type), given).filter((a): a is NotifyAction => a.kind === 'notify');

describe('a load just dispatched', () => {
  it('tells the driver where and when, not just that something happened', () => {
    const [notice] = notices(loadDispatchedAlertRule, 'load.dispatched', facts());

    expect(notice?.title).toBe('New load #1041');
    expect(notice?.body).toBe('Memphis Rail Yard, 08:00 on Dec 1.');
    expect(notice?.href).toBe('/d');
  });

  // Dispatching, unassigning and dispatching again should leave one
  // notification on the phone, not three.
  it('replaces its own earlier notification', () => {
    const [notice] = notices(loadDispatchedAlertRule, 'load.dispatched', facts());
    expect(notice?.tag).toBe('load:00000000-0000-0000-0000-0000000000l1');
  });

  it('says so plainly when there is no appointment or no stop', () => {
    const noTime = facts({ stop: { name: 'Memphis Rail Yard', apptStart: null, seq: 1 } });
    expect(notices(loadDispatchedAlertRule, 'load.dispatched', noTime)[0]?.body).toContain(
      'no appointment given',
    );

    const noStop = facts({ stop: null });
    expect(notices(loadDispatchedAlertRule, 'load.dispatched', noStop)[0]?.body).toBe(
      'No stops on it yet.',
    );
  });

  it('tells nobody when there is nobody on it', () => {
    expect(notices(loadDispatchedAlertRule, 'load.dispatched', facts({ driverId: null }))).toEqual(
      [],
    );
    expect(notices(loadDispatchedAlertRule, 'load.dispatched', {})).toEqual([]);
  });
});

describe('an appointment that moved', () => {
  it('tells the driver the new time', () => {
    const [notice] = notices(stopRescheduledAlertRule, 'stop.rescheduled', facts());

    expect(notice?.title).toBe('#1041 has a new time');
    expect(notice?.body).toContain('08:00 on Dec 1');
    expect(notice?.tag).toContain('stop:');
  });

  // The office moves appointments on loads it is still planning all day.
  it('stays quiet about a load nobody is driving yet', () => {
    for (const status of ['draft', 'booked', 'delivered', 'cancelled']) {
      expect(
        notices(stopRescheduledAlertRule, 'stop.rescheduled', facts({ loadStatus: status })),
      ).toEqual([]);
    }
  });

  it('speaks up about one already on the road', () => {
    expect(
      notices(stopRescheduledAlertRule, 'stop.rescheduled', facts({ loadStatus: 'in_transit' })),
    ).toHaveLength(1);
  });
});

describe('the catalogue', () => {
  it('has both, running by themselves unless a carrier says otherwise', () => {
    expect(rulesForEvent('load.dispatched').map((rule) => rule.key)).toContain(
      'load.dispatched.tell_driver',
    );
    expect(rulesForEvent('stop.rescheduled').map((rule) => rule.key)).toContain(
      'stop.rescheduled.tell_driver',
    );

    expect(defaultModeFor('load.dispatched.tell_driver')).toBe('auto');
    expect(defaultModeFor('stop.rescheduled.tell_driver')).toBe('auto');
  });
});

describe('a deadline in the notification', () => {
  const body = (stop: { name: string; apptStart: string | null; apptEnd: string | null; seq: number }) =>
    notices(loadDispatchedAlertRule, 'load.dispatched', facts({ stop }))[0]?.body;

  it('says the deadline outright', () => {
    expect(body({ name: 'Store 1738', apptStart: null, apptEnd: '2026-12-23T12:00', seq: 2 })).toBe(
      'Store 1738, by 12:00 on Dec 23.',
    );
    expect(body({ name: 'Store 1738', apptStart: '2026-12-22T08:00', apptEnd: '2026-12-23T12:00', seq: 2 })).toBe(
      'Store 1738, 08:00 on Dec 22, deadline 12:00 on Dec 23.',
    );
    expect(body({ name: 'Store 1738', apptStart: '2026-12-22T00:00', apptEnd: '2026-12-22T23:59', seq: 2 })).toBe(
      'Store 1738, any time on Dec 22.',
    );
  });
});
