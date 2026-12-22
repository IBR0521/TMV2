/**
 * What a stop's deadline means for the load: late, on time, or not going to
 * make it.
 *
 * The owner, 21 December 2026: "if deadline is changed or added, then whole
 * thing should do its thing based on what changed". Before this, every screen
 * worked out "late" for itself from the appointment alone, and the deadline
 * was shown and then ignored. Now one rule says when a stop is due, and one
 * projection says when the truck will get there, and everything reads both.
 *
 * Pure: the clock is passed in.
 */
import { distanceMiles, type Place } from './dispatch';

export type TimedStop = {
  seq: number;
  /** Instants, as stored. */
  apptStart: string | null;
  apptEnd: string | null;
  arrivedAt: string | null;
  departedAt: string | null;
  /** Where the dock is, once geocoded. */
  place: Place | null;
};

/** Grace before a stop counts as late: a dock ten minutes behind is a Tuesday. */
export const LATE_GRACE_MINUTES = 30;
/** Time at a dock, loading or unloading, when projecting the next one. */
export const DWELL_HOURS = 2;
/** Roads are longer than straight lines. */
export const ROAD_FACTOR = 1.2;

const HOUR = 3_600_000;
/** Average road speed with traffic and fuel stops, the figure dispatchers plan on. */
export const MILES_AN_HOUR = 50;
/** Driving a driver does before the rest the hours rules require, and that rest. */
export const DRIVING_HOURS_BEFORE_REST = 11;
export const REST_HOURS = 10;

/**
 * Hours a leg takes on the road: 50 mph, with a 10-hour rest after every 11
 * hours of driving. It used to be 550 miles a day spread over 24 hours, about
 * 23 mph around the clock: a fair average over a long haul, but it had a
 * 249-mile morning run arriving after dark and called a same-day delivery
 * "misses its deadline". Over a long haul the two agree: 550 miles is 11
 * hours of driving, and a day with its rest.
 */
export function driveHours(miles: number): number {
  if (miles <= 0) return 0;
  const driving = miles / MILES_AN_HOUR;
  const rests = Math.max(0, Math.ceil(driving / DRIVING_HOURS_BEFORE_REST) - 1);
  return driving + rests * REST_HOURS;
}

/** The moment a stop is late after: its deadline, or its appointment when there is no deadline. */
export function dueAt(stop: Pick<TimedStop, 'apptStart' | 'apptEnd'>): string | null {
  return stop.apptEnd ?? stop.apptStart;
}

/** Not there yet, and past due by more than the grace. */
export function isLate(stop: Pick<TimedStop, 'apptStart' | 'apptEnd' | 'arrivedAt'>, now: Date): boolean {
  const due = dueAt(stop);
  if (stop.arrivedAt !== null || due === null) return false;
  return now.getTime() - Date.parse(due) > LATE_GRACE_MINUTES * 60_000;
}

export type StopOutlook = {
  seq: number;
  /** When the truck should get there, or null when it cannot be told (or it is there already). */
  eta: string | null;
  /** Past due and not there. */
  late: boolean;
  /** Not late yet, but at the truck's pace it reaches the dock after the deadline. */
  atRisk: boolean;
};

export type LoadOutlook = {
  stops: StopOutlook[];
  /** Any stop past due and not reached. */
  late: boolean;
  /** The first stop that will miss its deadline, if any. */
  misses: { seq: number; due: string; eta: string } | null;
};

/**
 * Every stop's prospects, in the order the truck drives them.
 *
 * The truck starts from what has happened (the last departure or arrival) or,
 * before anything has, from the first stop's appointment; it drives as
 * driveHours says and spends DWELL_HOURS at each dock; it waits for an
 * appointment it is early for; and it cannot arrive in the past. Legs are
 * straight lines between geocoded docks times ROAD_FACTOR, scaled to the
 * load's own miles when those are known. A leg that cannot be measured stops
 * the projection there, rather than guessing.
 */
export function loadOutlook(stops: readonly TimedStop[], totalMiles: number | null, now: Date): LoadOutlook {
  const ordered = [...stops].sort((a, b) => a.seq - b.seq);

  // Leg lengths, straight line times the road factor, then scaled to the
  // miles on the paperwork when every leg could be measured.
  const legs: (number | null)[] = ordered.map((stop, index) => {
    const previous = index === 0 ? null : ordered[index - 1]!;
    if (previous === null) return 0;
    if (previous.place === null || stop.place === null) return null;
    return distanceMiles(previous.place, stop.place) * ROAD_FACTOR;
  });
  const measured = legs.every((leg) => leg !== null);
  const sum = legs.reduce<number>((total, leg) => total + (leg ?? 0), 0);
  const scale = measured && totalMiles !== null && totalMiles > 0 && sum > 0 ? totalMiles / sum : 1;
  // With no docks on the map but the miles known, the miles are shared evenly.
  const unmeasured = legs.filter((leg, index) => index > 0 && leg === null).length;
  const knownSum = legs.reduce<number>((total, leg) => total + (leg ?? 0), 0);
  const share =
    unmeasured > 0 && totalMiles !== null && totalMiles > knownSum ? (totalMiles - knownSum) / unmeasured : null;

  const out: StopOutlook[] = [];
  let clock: number | null = null;

  for (const [index, stop] of ordered.entries()) {
    const late = isLate(stop, now);

    if (stop.departedAt !== null) {
      clock = Date.parse(stop.departedAt);
      out.push({ seq: stop.seq, eta: null, late: false, atRisk: false });
      continue;
    }
    if (stop.arrivedAt !== null) {
      clock = Math.max(Date.parse(stop.arrivedAt) + DWELL_HOURS * HOUR, now.getTime());
      out.push({ seq: stop.seq, eta: null, late: false, atRisk: false });
      continue;
    }

    let eta: number | null;
    if (clock === null) {
      // Nothing done yet: the first stop is when it is booked for.
      const booked = stop.apptStart ?? stop.apptEnd;
      eta = index === 0 && booked !== null ? Date.parse(booked) : null;
    } else {
      const leg = legs[index] === null ? share : legs[index]! * scale;
      eta = leg === null ? null : clock + driveHours(leg) * HOUR;
    }

    if (eta !== null) {
      // Early for an appointment means waiting for it; nobody arrives in the past.
      if (stop.apptStart !== null) eta = Math.max(eta, Date.parse(stop.apptStart));
      eta = Math.max(eta, now.getTime());
    }

    const due = dueAt(stop);
    const atRisk = !late && eta !== null && due !== null && eta > Date.parse(due);
    out.push({ seq: stop.seq, eta: eta === null ? null : new Date(eta).toISOString(), late, atRisk });
    clock = eta === null ? null : eta + DWELL_HOURS * HOUR;
  }

  const firstMiss = out.find((stop) => stop.atRisk);
  const missedStop = firstMiss === undefined ? undefined : ordered.find((stop) => stop.seq === firstMiss.seq);
  const missedDue = missedStop === undefined ? null : dueAt(missedStop);

  return {
    stops: out,
    late: out.some((stop) => stop.late),
    misses:
      firstMiss === undefined || firstMiss.eta === null || missedDue === null
        ? null
        : { seq: firstMiss.seq, due: missedDue, eta: firstMiss.eta },
  };
}

/** "Dec 23, 12:00" at the dock. */
function atDock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(iso));
}

/**
 * The orange words beside a stop, or null when it is fine: "Late · due
 * Dec 23, 12:00" or "Misses its deadline · gets there about Dec 25, 16:00".
 */
export function stopWarning(
  outlook: LoadOutlook,
  stop: Pick<TimedStop, 'seq' | 'apptStart' | 'apptEnd'>,
  timeZone: string,
): string | null {
  const mine = outlook.stops.find((entry) => entry.seq === stop.seq);
  const due = dueAt(stop);
  if (mine === undefined || due === null) return null;
  if (mine.late) return `Late · due ${atDock(due, timeZone)}`;
  if (mine.atRisk && mine.eta !== null) return `Misses its deadline · gets there about ${atDock(mine.eta, timeZone)}`;
  return null;
}

/**
 * What is wrong with a load's deadlines, the one answer every screen gives.
 *
 * Found in review (22 December 2026): Today said "All on time" while Dispatch
 * said #1066 would miss its deadline. Today counted only stops already past
 * their window; Dispatch also counted a deadline the truck will miss at its
 * pace. Both now ask this. Only a load still to be run can be in trouble.
 */
export function deadlineTrouble(status: string, outlook: LoadOutlook): 'late' | 'misses' | null {
  const running = status === 'booked' || status === 'dispatched' || status === 'in_transit';
  if (!running) return null;
  if (outlook.late) return 'late';
  return outlook.misses === null ? null : 'misses';
}
