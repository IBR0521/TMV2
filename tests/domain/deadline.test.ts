import { describe, expect, it } from 'vitest';
import { dueAt, isLate, loadOutlook, stopWarning, type TimedStop } from '@/domain/deadline';

const stop = (over: Partial<TimedStop> = {}): TimedStop => ({
  seq: 1,
  apptStart: null,
  apptEnd: null,
  arrivedAt: null,
  departedAt: null,
  place: null,
  ...over,
});

// Orange, VA and The Villages, FL: about 680 straight miles apart.
const ORANGE = { lat: 38.245, lng: -78.111 };
const VILLAGES = { lat: 28.934, lng: -81.96 };

describe('when a stop is due', () => {
  it('is its deadline, or its appointment when there is none', () => {
    expect(dueAt(stop({ apptStart: '2026-12-21T14:00:00Z', apptEnd: '2026-12-23T17:00:00Z' }))).toBe('2026-12-23T17:00:00Z');
    expect(dueAt(stop({ apptStart: '2026-12-21T14:00:00Z' }))).toBe('2026-12-21T14:00:00Z');
    expect(dueAt(stop())).toBeNull();
  });

  it('is late only once the deadline has passed, not the start of the window', () => {
    const pickup = stop({ apptStart: '2026-12-21T14:00:00Z', apptEnd: '2026-12-23T17:00:00Z' });
    expect(isLate(pickup, new Date('2026-12-22T09:00:00Z'))).toBe(false);
    expect(isLate(pickup, new Date('2026-12-23T18:00:00Z'))).toBe(true);
    expect(isLate({ ...pickup, arrivedAt: '2026-12-23T16:00:00Z' }, new Date('2026-12-23T18:00:00Z'))).toBe(false);
  });
});

describe('whether the load makes its deadlines', () => {
  const now = new Date('2026-12-21T12:00:00Z');

  it('warns when the truck cannot reach the delivery before its deadline', () => {
    // 2,201 miles at 550 a day is four days; a deadline a day after pickup cannot be met.
    const outlook = loadOutlook(
      [
        stop({ seq: 1, apptStart: '2026-12-21T14:00:00Z', place: ORANGE }),
        stop({ seq: 2, apptEnd: '2026-12-22T17:00:00Z', place: VILLAGES }),
      ],
      2201,
      now,
    );
    expect(outlook.late).toBe(false);
    expect(outlook.misses?.seq).toBe(2);
    expect(outlook.misses?.due).toBe('2026-12-22T17:00:00Z');
    // Pickup 14:00, two hours at the dock, then 2,201 miles: four days on.
    expect(outlook.misses?.eta).toBe('2026-12-25T16:02:37.090Z');
  });

  it('is content when the deadline leaves room', () => {
    const outlook = loadOutlook(
      [
        stop({ seq: 1, apptStart: '2026-12-21T14:00:00Z', place: ORANGE }),
        stop({ seq: 2, apptEnd: '2026-12-28T17:00:00Z', place: VILLAGES }),
      ],
      2201,
      now,
    );
    expect(outlook.misses).toBeNull();
    expect(outlook.stops[1]?.eta).not.toBeNull();
  });

  it('projects from what happened: a truck that left late arrives late', () => {
    const outlook = loadOutlook(
      [
        stop({ seq: 1, apptStart: '2026-12-21T14:00:00Z', departedAt: '2026-12-21T12:00:00Z', place: ORANGE }),
        stop({ seq: 2, apptEnd: '2026-12-22T17:00:00Z', place: VILLAGES }),
      ],
      null,
      now,
    );
    // 680 straight miles × 1.2 ≈ 816 road miles: about a day and a half.
    expect(outlook.misses?.seq).toBe(2);
  });

  it('says a stop past its deadline and not reached is late', () => {
    const outlook = loadOutlook(
      [stop({ seq: 1, apptStart: '2026-12-20T14:00:00Z', apptEnd: '2026-12-20T18:00:00Z', place: ORANGE })],
      null,
      now,
    );
    expect(outlook.late).toBe(true);
    expect(outlook.misses).toBeNull();
  });

  it('does not guess past a leg it cannot measure', () => {
    const outlook = loadOutlook(
      [stop({ seq: 1, apptStart: '2026-12-21T14:00:00Z' }), stop({ seq: 2, apptEnd: '2026-12-21T15:00:00Z' })],
      null,
      now,
    );
    expect(outlook.stops[1]?.eta).toBeNull();
    expect(outlook.misses).toBeNull();
  });
});

describe('the words beside a stop', () => {
  it('says late, or when the truck will really get there', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    const stops = [
      stop({ seq: 1, apptStart: '2026-12-21T14:00:00Z', place: ORANGE }),
      stop({ seq: 2, apptEnd: '2026-12-22T17:00:00Z', place: VILLAGES }),
    ];
    const outlook = loadOutlook(stops, 2201, now);
    expect(stopWarning(outlook, stops[0]!, 'America/New_York')).toBeNull();
    expect(stopWarning(outlook, stops[1]!, 'America/New_York')).toBe(
      'Misses its deadline · gets there about Dec 25, 11:02',
    );

    const gone = [stop({ seq: 1, apptStart: '2026-12-20T14:00:00Z', apptEnd: '2026-12-20T18:00:00Z' })];
    expect(stopWarning(loadOutlook(gone, null, now), gone[0]!, 'America/New_York')).toBe('Late · due Dec 20, 13:00');
  });
});
