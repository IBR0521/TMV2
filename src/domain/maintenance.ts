/**
 * Keeping the trucks on the road.
 *
 * Pure: no database, no network, no clock. The caller passes today's date and
 * the unit's odometer in, which is what lets the tests state both and get a
 * known answer.
 *
 * docs/spec/spec.md, Data model (Maintenance group), and the maintenance.due
 * rule in the event catalogue.
 *
 * A schedule comes round on miles, on the calendar, or on whichever arrives
 * first. One function decides that, because the Maintenance screen colours on
 * it and the daily rule fires on it, and the two must not disagree about
 * whether an oil change is due.
 */
import { daysUntil } from './fleet';

export const UNIT_KINDS = ['truck', 'trailer'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const WORK_ORDER_STATUSES = ['planned', 'in_progress', 'done', 'void'] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

const UNIT_KIND_LABELS: Record<UnitKind, string> = {
  truck: 'Truck',
  trailer: 'Trailer',
};

const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  planned: 'Planned',
  in_progress: 'In the shop',
  done: 'Done',
  void: 'Void',
};

export function unitKindLabel(kind: UnitKind): string {
  return UNIT_KIND_LABELS[kind];
}

export function workOrderStatusLabel(status: WorkOrderStatus): string {
  return WORK_ORDER_STATUS_LABELS[status];
}

/** Which statuses still count as work the shop owes the fleet. */
export const OPEN_WORK_ORDER_STATUSES = ['planned', 'in_progress'] as const;

export function workOrderIsOpen(status: WorkOrderStatus): boolean {
  return status === 'planned' || status === 'in_progress';
}

/**
 * What a company can be reminded about. Free text is allowed on the row — a
 * carrier knows its own trucks — but these are the ones offered first, so
 * "Oil change" and "oil chg" do not end up as two schedules on one truck.
 */
export const COMMON_TASKS = [
  'Oil change',
  'PM service',
  'Tyres',
  'Brakes',
  'DOT annual inspection',
  'Greasing',
  'Air filter',
  'Coolant',
  'DPF cleaning',
  'Trailer inspection',
] as const;

// ---------------------------------------------------------------------------
// When it comes round
// ---------------------------------------------------------------------------
export type Schedule = {
  /** Miles between services, or null when this one runs on the calendar. */
  intervalMiles: number | null;
  /** Days between services, or null when this one runs on miles. */
  intervalDays: number | null;
  lastDoneOn: string | null;
  lastDoneOdometer: number | null;
};

export const DUE_STATES = ['overdue', 'due', 'soon', 'ok'] as const;
export type DueState = (typeof DUE_STATES)[number];

/** Worst first, so the side that arrives sooner decides. */
const SEVERITY: Record<DueState, number> = { overdue: 3, due: 2, soon: 1, ok: 0 };

/** Inside 500 miles is due; inside 2,000 is worth knowing about. */
export const DUE_MILES = 500;
export const SOON_MILES = 2_000;
/** Inside a week is due; inside a month is worth knowing about. */
export const DUE_DAYS = 7;
export const SOON_DAYS = 30;

export type Due = {
  state: DueState;
  /** Miles until it comes round, negative once it has passed. Null when the
   *  schedule does not run on miles, or the odometer is not known. */
  milesLeft: number | null;
  /** Days until it comes round, negative once it has passed. */
  daysLeft: number | null;
  /** Which side of the schedule decided the state. */
  by: 'miles' | 'days' | 'never';
  /** What a chip says: "Overdue by 1,200 miles", "Due in 3 days", "Valid". */
  label: string;
};

function milesState(left: number): DueState {
  if (left < 0) return 'overdue';
  if (left <= DUE_MILES) return 'due';
  if (left <= SOON_MILES) return 'soon';
  return 'ok';
}

function daysState(left: number): DueState {
  if (left < 0) return 'overdue';
  if (left <= DUE_DAYS) return 'due';
  if (left <= SOON_DAYS) return 'soon';
  return 'ok';
}

function addDays(date: string, days: number): string {
  const at = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(at)) throw new Error(`addDays: expected YYYY-MM-DD, got "${date}"`);
  return new Date(at + days * 86_400_000).toISOString().slice(0, 10);
}

/** The odometer reading, or the day, this schedule next comes round on. */
export function nextDue(schedule: Schedule): { atMiles: number | null; onDate: string | null } {
  return {
    atMiles:
      schedule.intervalMiles === null || schedule.lastDoneOdometer === null
        ? null
        : schedule.lastDoneOdometer + schedule.intervalMiles,
    onDate:
      schedule.intervalDays === null || schedule.lastDoneOn === null
        ? null
        : addDays(schedule.lastDoneOn, schedule.intervalDays),
  };
}

/**
 * How close a schedule is to coming round.
 *
 * A schedule that has never been done is due now rather than quietly ok: the
 * carrier set the reminder because the work matters, and an interval with
 * nothing to count from cannot be counted. That is the "never" case, and it
 * says so on the chip instead of inventing a number.
 *
 * Where both sides are known the worse one wins, which is what "whichever
 * arrives first" means on a brake check set to 6 months or 30,000 miles.
 */
export function dueOf(
  schedule: Schedule,
  { odometer, today }: { odometer: number | null; today: string },
): Due {
  const next = nextDue(schedule);

  const milesLeft = next.atMiles === null || odometer === null ? null : next.atMiles - odometer;
  const daysLeft = next.onDate === null ? null : daysUntil(next.onDate, today);

  const sides: { state: DueState; by: 'miles' | 'days'; label: string }[] = [];
  if (milesLeft !== null) {
    sides.push({ state: milesState(milesLeft), by: 'miles', label: mileWords(milesLeft) });
  }
  if (daysLeft !== null) {
    sides.push({ state: daysState(daysLeft), by: 'days', label: dayWords(daysLeft) });
  }

  // Nothing to count from: either it has never been done, or the truck has no
  // odometer reading and the schedule only runs on miles.
  if (sides.length === 0) {
    const everDone = schedule.lastDoneOn !== null || schedule.lastDoneOdometer !== null;
    return {
      state: everDone ? 'soon' : 'due',
      milesLeft: null,
      daysLeft: null,
      by: 'never',
      label: everDone ? 'No odometer reading' : 'Never done',
    };
  }

  const worst = sides.reduce((held, side) =>
    SEVERITY[side.state] > SEVERITY[held.state] ? side : held,
  );

  return { state: worst.state, milesLeft, daysLeft, by: worst.by, label: worst.label };
}

/** "Overdue by 1,200 miles", "In 8,400 miles". */
export function mileWords(left: number): string {
  if (left < 0) return `Overdue by ${Math.abs(left).toLocaleString('en-US')} miles`;
  if (left === 0) return 'Due now';
  if (left <= SOON_MILES) return `In ${left.toLocaleString('en-US')} miles`;
  return 'Valid';
}

/** "Overdue by 3 days", "Due in 3 days". */
export function dayWords(left: number): string {
  if (left < 0) {
    const days = Math.abs(left);
    return days === 1 ? 'Overdue by a day' : `Overdue by ${days} days`;
  }
  if (left === 0) return 'Due today';
  if (left === 1) return 'Due tomorrow';
  if (left <= SOON_DAYS) return `Due in ${left} days`;
  return 'Valid';
}

/**
 * Whether the daily rule should speak up, and under which band.
 *
 * Banded rather than exact so the job can miss a day without going quiet, and
 * can run every day without saying the same thing twice: the caller dedupes
 * on (schedule, band), so a schedule that slides from soon to due produces a
 * second card and a schedule that stays due produces none.
 */
export function dueBand(due: Due): 'overdue' | 'due' | 'soon' | null {
  return due.state === 'ok' ? null : due.state;
}

/**
 * Where a schedule stands once the work has been done.
 *
 * The odometer only moves forward: a truck read at 512,000 last service and
 * typed as 51,200 on the work order is a typo, and letting it through would
 * make the next oil change overdue by 460,000 miles.
 */
export function rolledForward(
  schedule: Schedule,
  done: { completedOn: string; odometerMiles: number | null },
): { lastDoneOn: string; lastDoneOdometer: number | null } {
  const forward =
    done.odometerMiles !== null &&
    (schedule.lastDoneOdometer === null || done.odometerMiles >= schedule.lastDoneOdometer);

  return {
    lastDoneOn: done.completedOn,
    lastDoneOdometer: forward ? done.odometerMiles : schedule.lastDoneOdometer,
  };
}

// ---------------------------------------------------------------------------
// The card on Today
// ---------------------------------------------------------------------------
/**
 * Which round of a schedule a reminder belongs to: the service it counts from.
 *
 * Cards are never raised twice for the same key, in any state, so a card the
 * office dismissed stays dismissed. The key used to be the schedule and the
 * band alone, which meant one reminder per schedule for ever: after the first
 * service, "due" had already been said. With the round in the key, finishing
 * the work starts a new round and the next reminder can come.
 */
export function maintenanceCycle(lastDoneOn: string | null, lastDoneOdometer: number | null): string {
  return `${lastDoneOn ?? 'never'}@${lastDoneOdometer ?? '-'}`;
}

/** Every card about one schedule starts with this, whatever its round or band. */
export function maintenanceCardPrefix(scheduleId: string): string {
  return `maintenance.due:${scheduleId}:`;
}

export function maintenanceCardKey(scheduleId: string, cycle: string, band: string): string {
  return `${maintenanceCardPrefix(scheduleId)}${cycle}:${band}`;
}

/** The key cards had before the round was in it (until 21 December 2026). */
export function legacyMaintenanceCardKey(scheduleId: string, band: string): string {
  return `${maintenanceCardPrefix(scheduleId)}${band}`;
}
