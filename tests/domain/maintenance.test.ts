import { describe, expect, it } from 'vitest';
import {
  dueBand,
  dueOf,
  nextDue,
  rolledForward,
  type Schedule,
  workOrderIsOpen,
  workOrderStatusLabel,
} from '@/domain/maintenance';

/**
 * When a service comes round.
 *
 * docs/spec/spec.md, the maintenance.due rule: "Service due by miles or
 * date". Both sides are checked here with dates and odometer readings stated
 * in the test, because the screen colours on this and the daily job fires on
 * it, and neither can be allowed to drift.
 */
const TODAY = '2026-11-30';

const onMiles: Schedule = {
  intervalMiles: 25_000,
  intervalDays: null,
  lastDoneOn: '2026-08-01',
  lastDoneOdometer: 500_000,
};

const onDays: Schedule = {
  intervalMiles: null,
  intervalDays: 365,
  lastDoneOn: '2026-03-15',
  lastDoneOdometer: null,
};

describe('nextDue', () => {
  it('adds the interval to what was last recorded', () => {
    expect(nextDue(onMiles)).toEqual({ atMiles: 525_000, onDate: null });
    expect(nextDue(onDays)).toEqual({ atMiles: null, onDate: '2027-03-15' });
  });

  it('has nothing to add to when the service has never been done', () => {
    expect(nextDue({ ...onMiles, lastDoneOdometer: null })).toEqual({
      atMiles: null,
      onDate: null,
    });
  });
});

describe('dueOf, on miles', () => {
  it('is ok a long way out', () => {
    const due = dueOf(onMiles, { odometer: 510_000, today: TODAY });
    expect(due.state).toBe('ok');
    expect(due.milesLeft).toBe(15_000);
    expect(due.label).toBe('Valid');
  });

  it('is worth knowing about inside 2,000 miles', () => {
    const due = dueOf(onMiles, { odometer: 523_400, today: TODAY });
    expect(due.state).toBe('soon');
    expect(due.label).toBe('In 1,600 miles');
  });

  it('is due inside 500 miles', () => {
    const due = dueOf(onMiles, { odometer: 524_600, today: TODAY });
    expect(due.state).toBe('due');
    expect(due.label).toBe('In 400 miles');
  });

  it('is overdue once the reading has passed it', () => {
    const due = dueOf(onMiles, { odometer: 526_200, today: TODAY });
    expect(due.state).toBe('overdue');
    expect(due.milesLeft).toBe(-1_200);
    expect(due.label).toBe('Overdue by 1,200 miles');
    expect(due.by).toBe('miles');
  });

  it('says so rather than guessing when the truck has no reading', () => {
    const due = dueOf(onMiles, { odometer: null, today: TODAY });
    expect(due.state).toBe('soon');
    expect(due.by).toBe('never');
    expect(due.label).toBe('No odometer reading');
  });
});

describe('dueOf, on the calendar', () => {
  it('counts the days to the anniversary', () => {
    const due = dueOf(onDays, { odometer: 510_000, today: '2027-03-10' });
    expect(due.state).toBe('due');
    expect(due.daysLeft).toBe(5);
    expect(due.label).toBe('Due in 5 days');
  });

  it('is overdue after it', () => {
    const due = dueOf(onDays, { odometer: null, today: '2027-03-16' });
    expect(due.state).toBe('overdue');
    expect(due.label).toBe('Overdue by a day');
  });

  it('reads a date column as UTC, so nothing expires a day early', () => {
    const due = dueOf(onDays, { odometer: null, today: '2027-03-15' });
    expect(due.daysLeft).toBe(0);
    expect(due.label).toBe('Due today');
  });
});

describe('dueOf, whichever arrives first', () => {
  const both: Schedule = {
    intervalMiles: 30_000,
    intervalDays: 180,
    lastDoneOn: '2026-11-01',
    lastDoneOdometer: 500_000,
  };

  it('takes the miles when the miles are closer', () => {
    // 29 days into a 180-day interval, but 400 miles short of 30,000.
    const due = dueOf(both, { odometer: 529_600, today: TODAY });
    expect(due.state).toBe('due');
    expect(due.by).toBe('miles');
    expect(due.daysLeft).toBe(151);
  });

  it('takes the days when the days are closer', () => {
    const due = dueOf(both, { odometer: 505_000, today: '2027-05-01' });
    expect(due.state).toBe('overdue');
    expect(due.by).toBe('days');
    expect(due.milesLeft).toBe(25_000);
  });
});

describe('dueOf, never done', () => {
  it('is due now, because an interval with nothing to count from cannot wait', () => {
    const due = dueOf(
      { intervalMiles: 25_000, intervalDays: null, lastDoneOn: null, lastDoneOdometer: null },
      { odometer: 500_000, today: TODAY },
    );
    expect(due.state).toBe('due');
    expect(due.by).toBe('never');
    expect(due.label).toBe('Never done');
  });
});

describe('dueBand', () => {
  it('is silent while a schedule is ok', () => {
    expect(dueBand(dueOf(onMiles, { odometer: 510_000, today: TODAY }))).toBeNull();
  });

  it('names the band, so the same state cannot be suggested twice', () => {
    expect(dueBand(dueOf(onMiles, { odometer: 523_400, today: TODAY }))).toBe('soon');
    expect(dueBand(dueOf(onMiles, { odometer: 524_600, today: TODAY }))).toBe('due');
    expect(dueBand(dueOf(onMiles, { odometer: 526_200, today: TODAY }))).toBe('overdue');
  });
});

describe('rolledForward', () => {
  it('moves the schedule on to what the shop recorded', () => {
    expect(rolledForward(onMiles, { completedOn: '2026-11-28', odometerMiles: 525_400 })).toEqual({
      lastDoneOn: '2026-11-28',
      lastDoneOdometer: 525_400,
    });
  });

  it('keeps the old reading when the new one is lower, because that is a typo', () => {
    expect(rolledForward(onMiles, { completedOn: '2026-11-28', odometerMiles: 52_540 })).toEqual({
      lastDoneOn: '2026-11-28',
      lastDoneOdometer: 500_000,
    });
  });

  it('records the day even when nobody read the odometer', () => {
    expect(rolledForward(onDays, { completedOn: '2027-03-20', odometerMiles: null })).toEqual({
      lastDoneOn: '2027-03-20',
      lastDoneOdometer: null,
    });
  });
});

describe('work orders', () => {
  it('counts planned and in-progress work as still owed', () => {
    expect(workOrderIsOpen('planned')).toBe(true);
    expect(workOrderIsOpen('in_progress')).toBe(true);
    expect(workOrderIsOpen('done')).toBe(false);
    expect(workOrderIsOpen('void')).toBe(false);
  });

  it('says in the shop rather than in_progress', () => {
    expect(workOrderStatusLabel('in_progress')).toBe('In the shop');
  });
});
