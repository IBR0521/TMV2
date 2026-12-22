import { describe, expect, it } from 'vitest';
import { apptWords, dayWords, instantFromWallClock, wallClockOf, appointmentLabel, zoneMark } from '@/domain/time';

/**
 * The bug this module was written for: a dispatcher typed 08:00 for a Memphis
 * pickup and the load was saved as 21:00 the previous day, because the server
 * read the wall-clock string in its own zone. Every case here is a time
 * somebody would actually type.
 */
describe('a wall-clock time in a named zone', () => {
  it('means that time at that place, not on the server', () => {
    // 08:00 Central in winter is 14:00 UTC.
    expect(instantFromWallClock('2026-11-30T08:00', 'America/Chicago')).toBe(
      '2026-11-30T14:00:00.000Z',
    );
  });

  it('follows the zone, not a fixed offset', () => {
    // Eastern is one hour ahead of Central, so the same clock time is earlier.
    expect(instantFromWallClock('2026-11-30T08:00', 'America/New_York')).toBe(
      '2026-11-30T13:00:00.000Z',
    );
    expect(instantFromWallClock('2026-11-30T08:00', 'America/Los_Angeles')).toBe(
      '2026-11-30T16:00:00.000Z',
    );
  });

  // Phoenix does not change its clocks, which is exactly the sort of thing a
  // fixed offset gets wrong twice a year.
  it('knows Arizona does not move', () => {
    expect(instantFromWallClock('2026-07-15T08:00', 'America/Phoenix')).toBe(
      '2026-07-15T15:00:00.000Z',
    );
    expect(instantFromWallClock('2026-12-15T08:00', 'America/Phoenix')).toBe(
      '2026-12-15T15:00:00.000Z',
    );
  });

  it('knows Central does', () => {
    expect(instantFromWallClock('2026-07-15T08:00', 'America/Chicago')).toBe(
      '2026-07-15T13:00:00.000Z',
    );
    expect(instantFromWallClock('2026-12-15T08:00', 'America/Chicago')).toBe(
      '2026-12-15T14:00:00.000Z',
    );
  });

  it('takes seconds if they are there', () => {
    expect(instantFromWallClock('2026-11-30T08:30:45', 'America/Chicago')).toBe(
      '2026-11-30T14:30:45.000Z',
    );
  });

  it('is nothing at all when it is not a wall-clock time', () => {
    expect(instantFromWallClock('', 'America/Chicago')).toBeNull();
    expect(instantFromWallClock('tomorrow morning', 'America/Chicago')).toBeNull();
    expect(instantFromWallClock('2026-11-30', 'America/Chicago')).toBeNull();
    // An instant is not a wall-clock time: it already carries a zone.
    expect(instantFromWallClock('2026-11-30T14:00:00Z', 'America/Chicago')).toBeNull();
  });
});

describe('putting an appointment back in a form', () => {
  it('reads the clock on the wall at that facility', () => {
    expect(wallClockOf('2026-11-30T14:00:00.000Z', 'America/Chicago')).toBe('2026-11-30T08:00');
    expect(wallClockOf('2026-11-30T14:00:00.000Z', 'America/New_York')).toBe('2026-11-30T09:00');
  });

  it('comes back to where it started', () => {
    const typed = '2026-11-30T08:00';
    const instant = instantFromWallClock(typed, 'America/Chicago');
    expect(wallClockOf(instant ?? '', 'America/Chicago')).toBe(typed);
  });

  it('handles midnight without saying 24', () => {
    const instant = instantFromWallClock('2026-11-30T00:00', 'America/Chicago');
    expect(wallClockOf(instant ?? '', 'America/Chicago')).toBe('2026-11-30T00:00');
  });

  it('is nothing at all for something that is not an instant', () => {
    expect(wallClockOf('not a date', 'America/Chicago')).toBeNull();
  });
});

/**
 * The appointment as a dispatcher reads it.
 *
 * The dispatch board formatted this with no zone named at all, which means
 * the server's — UTC in production. A 08:00 appointment in Memphis appeared
 * as 14:00, on the screen where somebody decides whether a truck can make it,
 * while the day columns beside it were already being worked out in the
 * carrier's zone. The loads list had the same hole in the Pickup column.
 */
describe('an appointment, read by the office', () => {
  // 08:00 in Memphis on a winter Monday.
  const memphisEight = '2026-12-14T14:00:00Z';

  it('shows the clock on the wall of the dock', () => {
    expect(apptWords(memphisEight, 'America/Chicago', 'America/Chicago')).toBe('Mon 08:00');
  });

  it('says whose clock it is when it is not the office own', () => {
    // The same instant, read by an office in New York: the dock says 08:00
    // and the office says 09:00, so the dock's hour is named.
    expect(apptWords(memphisEight, 'America/Chicago', 'America/New_York')).toBe('Mon 08:00 CST');
  });

  it('stays quiet when both clocks read the same', () => {
    // Two names for one zone. Comparing the names would have marked this;
    // comparing what they read does not.
    expect(apptWords(memphisEight, 'America/New_York', 'US/Eastern')).toBe('Mon 09:00');
  });

  it('renders a date instead of a weekday where a list needs one', () => {
    expect(apptWords(memphisEight, 'America/Chicago', 'America/Chicago', 'date')).toBe(
      'Dec 14, 08:00',
    );
  });

  it('writes midnight as 00:00, never 24:00', () => {
    // Midnight in Chicago.
    expect(apptWords('2026-12-14T06:00:00Z', 'America/Chicago', 'America/Chicago')).toBe(
      'Mon 00:00',
    );
  });

  /**
   * A zone the database should never have held. Taking the whole dispatch
   * board down because one facility has a bad string in it would be a worse
   * failure than showing that one row in the office's clock.
   */
  it('falls back to the office clock rather than throwing', () => {
    expect(apptWords(memphisEight, 'Mars/Olympus_Mons', 'America/Chicago')).toBe('Mon 08:00');
  });

  it('says nothing at all for something that is not a time', () => {
    expect(apptWords('not a time', 'America/Chicago', 'America/Chicago')).toBe('');
  });
});

describe('a calendar date in words', () => {
  it('reads as month, day and year', () => {
    expect(dayWords('2026-12-17')).toBe('Dec 17, 2026');
    expect(dayWords('2027-01-08')).toBe('Jan 8, 2027');
  });

  it('does not move a day across a time zone, because it has none', () => {
    // new Date('2026-12-01') is midnight UTC, which is Nov 30 in Chicago.
    expect(dayWords('2026-12-01')).toBe('Dec 1, 2026');
  });

  it('leaves anything that is not a date as it was', () => {
    expect(dayWords('')).toBe('');
    expect(dayWords('soon')).toBe('soon');
    expect(dayWords('2026-13-01')).toBe('2026-13-01');
  });
});

describe('a stop appointment in words', () => {
  it('says "any time" for a date with no time', () => {
    // 00:00–23:59 in New York.
    expect(appointmentLabel('2026-12-22T05:00:00Z', '2026-12-23T04:59:00Z', 'America/New_York')).toBe('Dec 22 · any time');
  });

  it('gives the dock time otherwise', () => {
    expect(appointmentLabel('2026-12-18T14:00:00Z', null, 'America/New_York')).toBe('Dec 18, 09:00');
    expect(appointmentLabel(null, null, 'America/New_York')).toBe('No appointment');
  });

  it('gives a window, a deadline alone, and a window over two days', () => {
    expect(appointmentLabel('2026-12-22T13:00:00Z', '2026-12-22T22:00:00Z', 'America/New_York')).toBe('Dec 22, 08:00–17:00');
    expect(appointmentLabel(null, '2026-12-22T22:00:00Z', 'America/New_York')).toBe('By Dec 22, 17:00');
    expect(appointmentLabel('2026-12-21T13:00:00Z', '2026-12-22T22:00:00Z', 'America/New_York')).toBe(
      'Dec 21, 08:00 – Dec 22, 17:00',
    );
  });
});

describe('zoneMark', () => {
  it('marks a dock time when the office clock reads otherwise, and only then', () => {
    const instant = '2026-12-21T15:06:00Z';
    expect(zoneMark(instant, 'America/New_York', 'America/Chicago')).toBe(' EST');
    expect(zoneMark(instant, 'America/Chicago', 'America/Chicago')).toBe('');
    expect(zoneMark(instant, 'US/Eastern', 'America/New_York')).toBe('');
    expect(zoneMark(instant, 'Not/AZone', 'America/Chicago')).toBe('');
  });
});
