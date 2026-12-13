import { straightLineMiles, type Point } from './distance';

/**
 * Deciding that a truck has arrived somewhere, from where its phone has been.
 *
 * Pure: no database, no network, no clock of its own. Everything it decides
 * comes from the fixes it is handed, which is what lets the same rule run
 * against a day of real driving in a test.
 *
 * This is the part that takes the typing away. Today "the truck got there" is
 * a person: the driver taps Arrived, or the office rings and types it in. When
 * neither happens — and often neither happens — the board is wrong and the
 * detention nobody recorded is detention nobody bills. The phone already knows
 * where it is. This turns that into the same fact a tap would have made.
 *
 * It is deliberately slow to believe things. Two numbers do that work:
 *
 *   * Two radii, not one. A truck parked at the edge of a yard sits right on
 *     any single boundary and GPS jitter alone would have it arriving and
 *     leaving every few minutes. It has to come well inside to arrive, and go
 *     well outside to have left.
 *   * A dwell. Passing a Costco at 60 mph puts you inside 250 metres for about
 *     twenty seconds. Standing at its dock does not end after three minutes.
 *     That gap is the whole difference between "went there" and "drove past",
 *     and it is why this cannot be a single distance check.
 */
export type Fix = {
  /** ISO instant. When the phone was there, not when it got told. */
  at: string;
  lat: number;
  lng: number;
  /** Metres, as the device reported. A bad fix is thrown away, not averaged. */
  accuracyM?: number | null;
};

/** Inside this, and it is at the dock. */
export const ARRIVE_METRES = 250;

/**
 * Outside this, and it has gone. Wider than ARRIVE_METRES on purpose: the gap
 * between the two is what a truck can drift around in without changing its
 * mind.
 */
export const LEAVE_METRES = 400;

/** How long it has to stay inside before this believes it arrived. */
export const ARRIVE_MINUTES = 3;

/**
 * And how long outside before it believes it left. Longer than arriving: a
 * truck that moves across a yard to another door has not left, and a POD still
 * has to be signed after the wheels stop.
 */
export const LEAVE_MINUTES = 5;

/**
 * A fix vaguer than this says nothing worth acting on. Indoors, in a yard
 * between two warehouses, a phone will happily report a position half a mile
 * wide.
 */
export const WORST_USEFUL_ACCURACY_M = 500;

const METRES_PER_MILE = 1_609.344;

/** Straight-line metres, from the same maths the mileage estimate uses. */
export function metresBetween(from: Point, to: Point): number {
  return straightLineMiles(from, to) * METRES_PER_MILE;
}

/** Whether a fix is worth believing at all. */
export function usable(fix: Fix): boolean {
  if (Number.isNaN(Date.parse(fix.at))) return false;
  if (fix.accuracyM === undefined || fix.accuracyM === null) return true;
  return fix.accuracyM <= WORST_USEFUL_ACCURACY_M;
}

export type Visit = {
  /** When it got there, not when this became sure of it. */
  arrivedAt: string | null;
  /** Null while it is still there. */
  departedAt: string | null;
};

type State = 'in' | 'out';

/**
 * What the fixes say about one place: when the truck reached it and when it
 * left, or nulls where they do not say.
 *
 * A fix between the two radii changes nothing — it keeps whatever the truck
 * was already doing. That is the hysteresis, and it is why the answer does not
 * wobble when a phone's fix does.
 */
export function visitFrom(fixes: readonly Fix[], place: Point): Visit {
  const ordered = fixes
    .filter(usable)
    .map((fix) => ({ ...fix, ms: Date.parse(fix.at), away: metresBetween(fix, place) }))
    .sort((a, b) => a.ms - b.ms);

  if (ordered.length === 0) return { arrivedAt: null, departedAt: null };

  const arriveHeld = ARRIVE_MINUTES * 60_000;
  const leaveHeld = LEAVE_MINUTES * 60_000;

  let state: State = 'out';
  /** When the current run of this state began. */
  let since = ordered[0]!.ms;
  let runStartedAt = ordered[0]!.at;

  let arrivedAt: string | null = null;
  let departedAt: string | null = null;

  for (const fix of ordered) {
    const next: State =
      fix.away <= ARRIVE_METRES ? 'in' : fix.away >= LEAVE_METRES ? 'out' : state;

    if (next !== state) {
      state = next;
      since = fix.ms;
      runStartedAt = fix.at;
      continue;
    }

    const held = fix.ms - since;

    if (state === 'in' && arrivedAt === null && held >= arriveHeld) {
      arrivedAt = runStartedAt;
    }

    // Leaving only counts after arriving. A truck that was never here cannot
    // have left, however far away its phone has been all day.
    if (state === 'out' && arrivedAt !== null && departedAt === null && held >= leaveHeld) {
      // Only if the outside run began after the arrival; the opening run of
      // the day is not a departure.
      if (Date.parse(runStartedAt) > Date.parse(arrivedAt)) departedAt = runStartedAt;
    }
  }

  return { arrivedAt, departedAt };
}

export type Seen = { at: string; lat: number; lng: number };

/** The newest fix worth believing, for "last seen" on the board. */
export function lastSeen(fixes: readonly Fix[]): Seen | null {
  let newest: Fix | null = null;

  for (const fix of fixes) {
    if (!usable(fix)) continue;
    if (newest === null || Date.parse(fix.at) > Date.parse(newest.at)) newest = fix;
  }

  return newest === null ? null : { at: newest.at, lat: newest.lat, lng: newest.lng };
}

/**
 * How old a position is, in the words a dispatcher would use. The age is the
 * point: a position from four hours ago is not an answer to "where is it".
 */
export function seenWords(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60_000);

  if (Number.isNaN(minutes) || minutes < 0) return 'just now';
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} minutes ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;

  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
