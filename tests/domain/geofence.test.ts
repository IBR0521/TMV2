import { describe, expect, it } from 'vitest';
import {
  ARRIVE_METRES,
  LEAVE_METRES,
  lastSeen,
  metresBetween,
  seenWords,
  usable,
  visitFrom,
  type Fix,
} from '@/domain/geofence';

/**
 * Deciding a truck arrived, from where its phone has been.
 *
 * The cases that matter are not "is it near the dock" — that is a subtraction.
 * They are the two ways a naive version gets it wrong: a truck that drives
 * past at speed, and a truck parked on the boundary whose phone wanders.
 */

/** A real one: Costco Buford, from a manifest. */
const DOCK = { lat: 34.0787, lng: -83.9908 };

/** Metres north of a point, roughly. 1 degree of latitude is ~111,320 m. */
function north(from: { lat: number; lng: number }, metres: number) {
  return { lat: from.lat + metres / 111_320, lng: from.lng };
}

function track(
  start: string,
  everyMinutes: number,
  places: readonly { lat: number; lng: number }[],
): Fix[] {
  const from = Date.parse(start);
  return places.map((place, index) => ({
    at: new Date(from + index * everyMinutes * 60_000).toISOString(),
    lat: place.lat,
    lng: place.lng,
  }));
}

describe('how far apart two points are', () => {
  it('is zero for the same point', () => {
    expect(metresBetween(DOCK, DOCK)).toBeCloseTo(0, 5);
  });

  it('agrees with a degree of latitude', () => {
    // A tenth of a degree north is about 11.1 km.
    expect(metresBetween(DOCK, north(DOCK, 11_132))).toBeGreaterThan(11_000);
    expect(metresBetween(DOCK, north(DOCK, 11_132))).toBeLessThan(11_300);
  });
});

describe('a fix worth believing', () => {
  it('takes one with no accuracy reported', () => {
    expect(usable({ at: '2026-03-23T08:00:00Z', ...DOCK })).toBe(true);
  });

  it('throws away one too vague to mean anything', () => {
    expect(usable({ at: '2026-03-23T08:00:00Z', ...DOCK, accuracyM: 2_000 })).toBe(false);
    expect(usable({ at: '2026-03-23T08:00:00Z', ...DOCK, accuracyM: 30 })).toBe(true);
  });

  it('throws away one with no real time on it', () => {
    expect(usable({ at: 'whenever', ...DOCK })).toBe(false);
  });
});

describe('arriving', () => {
  it('says nothing from an empty day', () => {
    expect(visitFrom([], DOCK)).toEqual({ arrivedAt: null, departedAt: null });
  });

  it('notices a truck that pulls in and stays', () => {
    const fixes = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, 9_000),
      north(DOCK, 4_000),
      north(DOCK, 60), // 08:04 — at the dock
      north(DOCK, 40),
      north(DOCK, 50),
      north(DOCK, 45),
    ]);

    const visit = visitFrom(fixes, DOCK);

    // The time it got there, not the time this became sure.
    expect(visit.arrivedAt).toBe('2026-03-23T08:04:00.000Z');
    expect(visit.departedAt).toBeNull();
  });

  /**
   * The one a plain distance check gets wrong. Seven Costcos in a day means
   * driving past several of them; at 60 mph a truck is inside 250 metres for
   * about twenty seconds.
   */
  it('is not fooled by a truck driving past', () => {
    const fixes = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, 4_000),
      north(DOCK, 100), // one sample inside, then gone
      north(DOCK, 4_000),
      north(DOCK, 9_000),
    ]);

    expect(visitFrom(fixes, DOCK).arrivedAt).toBeNull();
  });

  it('is not fooled by a phone wandering on the boundary', () => {
    // Parked between the two radii, jittering. Nothing changes.
    const between = (ARRIVE_METRES + LEAVE_METRES) / 2;
    const fixes = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, between),
      north(DOCK, between + 40),
      north(DOCK, between - 40),
      north(DOCK, between),
      north(DOCK, between + 30),
    ]);

    expect(visitFrom(fixes, DOCK)).toEqual({ arrivedAt: null, departedAt: null });
  });
});

describe('leaving', () => {
  it('notices a truck that unloads and goes', () => {
    const fixes = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, 5_000),
      north(DOCK, 50), // 08:02 arrives
      north(DOCK, 45),
      north(DOCK, 60),
      north(DOCK, 50), // half an hour at the dock
      north(DOCK, 40),
      north(DOCK, 55),
      north(DOCK, 2_000), // 08:14 pulls out
      north(DOCK, 6_000),
      north(DOCK, 14_000),
      north(DOCK, 25_000),
    ]);

    const visit = visitFrom(fixes, DOCK);

    expect(visit.arrivedAt).toBe('2026-03-23T08:02:00.000Z');
    expect(visit.departedAt).toBe('2026-03-23T08:14:00.000Z');
  });

  it('does not call a trip across the yard a departure', () => {
    const fixes = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, 50),
      north(DOCK, 60),
      north(DOCK, 80),
      // Moved to another door, still well inside the leaving radius.
      north(DOCK, LEAVE_METRES - 60),
      north(DOCK, LEAVE_METRES - 80),
      north(DOCK, 70),
      north(DOCK, 55),
    ]);

    expect(visitFrom(fixes, DOCK).departedAt).toBeNull();
  });

  it('cannot leave a place it never reached', () => {
    const fixes = track('2026-03-23T08:00:00Z', 5, [
      north(DOCK, 30_000),
      north(DOCK, 60_000),
      north(DOCK, 90_000),
    ]);

    expect(visitFrom(fixes, DOCK)).toEqual({ arrivedAt: null, departedAt: null });
  });

  it('reads the day in order, whatever order it was sent in', () => {
    const ordered = track('2026-03-23T08:00:00Z', 2, [
      north(DOCK, 5_000),
      north(DOCK, 50),
      north(DOCK, 45),
      north(DOCK, 60),
      north(DOCK, 50),
    ]);

    // A phone with no signal sends its history in one go, and nothing
    // guarantees the order it arrives in.
    const shuffled = [ordered[3]!, ordered[0]!, ordered[4]!, ordered[1]!, ordered[2]!];

    expect(visitFrom(shuffled, DOCK)).toEqual(visitFrom(ordered, DOCK));
  });
});

describe('what the board shows', () => {
  it('takes the newest fix, not the last one in the list', () => {
    const fixes = track('2026-03-23T08:00:00Z', 10, [
      north(DOCK, 1_000),
      north(DOCK, 2_000),
      north(DOCK, 3_000),
    ]);

    expect(lastSeen([fixes[1]!, fixes[2]!, fixes[0]!])?.at).toBe('2026-03-23T08:20:00.000Z');
  });

  it('ignores a fix too vague to put on a screen', () => {
    const vague: Fix = { at: '2026-03-23T09:00:00Z', ...DOCK, accuracyM: 5_000 };
    const good: Fix = { at: '2026-03-23T08:00:00Z', ...DOCK, accuracyM: 20 };

    expect(lastSeen([vague, good])?.at).toBe('2026-03-23T08:00:00Z');
  });

  it('has nothing to show for a truck that has never reported', () => {
    expect(lastSeen([])).toBeNull();
  });

  /** The age is the point: an old position is not an answer to "where is it". */
  it('says how old it is in the words a dispatcher would use', () => {
    const now = new Date('2026-03-23T12:00:00Z');

    expect(seenWords('2026-03-23T11:59:30Z', now)).toBe('just now');
    expect(seenWords('2026-03-23T11:46:00Z', now)).toBe('14 minutes ago');
    expect(seenWords('2026-03-23T11:00:00Z', now)).toBe('an hour ago');
    expect(seenWords('2026-03-23T08:00:00Z', now)).toBe('4 hours ago');
    expect(seenWords('2026-03-22T08:00:00Z', now)).toBe('yesterday');
    expect(seenWords('2026-03-20T08:00:00Z', now)).toBe('3 days ago');
  });

  it('does not say a fix from the future is old', () => {
    const now = new Date('2026-03-23T12:00:00Z');
    expect(seenWords('2026-03-23T12:05:00Z', now)).toBe('just now');
  });
});
