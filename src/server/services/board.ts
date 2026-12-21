import { deadlineTrouble } from '@/domain/deadline';
import { holdsFor } from './road-ready';
import { estimatedDeliveryAt, needsADriver, stillRunningInto } from '@/domain/dispatch';
import { seenWords } from '@/domain/geofence';
import type { Ctx } from '../context';
import { todayInZone } from '../clock';
import { lastSeenByDriver } from './positions';
import { fail } from '../db/errors';
import { listLoads, type LoadRow } from './loads';

/**
 * The dispatch board: trucks down the side, days across the top, and the loads
 * waiting for a driver beside it (docs/spec/screens.md, row 5).
 *
 * Everything here is derived from loads and stops rather than stored. There is
 * no "where is truck 117 on Thursday" table to go stale: a load with a pickup
 * on Wednesday and a delivery on Friday occupies Wednesday to Friday because
 * that is what its stops say.
 *
 * The window is a week, starting today in the carrier's own zone unless the
 * screen asks for another first day; the arrows move it a week at a time.
 * Past days show what ran, delivered loads included, so last week can be
 * looked back on; only today and later have "Available" gaps, because a gap
 * yesterday is not something anybody can fill.
 */
export const BOARD_DAYS = 7;

export type BoardDay = { date: string; label: string; today: boolean };

export type BoardBlock = {
  loadId: string | null;
  kind: 'load' | 'late' | 'free' | 'suggested' | 'home';
  startDay: number;
  span: number;
  title: string;
  detail: string | null;
};

export type BoardTruck = {
  truckId: string;
  unit: string;
  driver: string;
  /**
   * When this truck last said where it was, in words. Null when nothing has
   * ever reported — a carrier with no phones running the app, which is every
   * carrier until they install it.
   *
   * The age is the point. "Where is it" has no useful answer without "as of
   * when", and a position from four hours ago is a different fact from one
   * from four minutes ago.
   */
  seen: string | null;
  blocks: BoardBlock[];
};

export type Board = {
  days: BoardDay[];
  /**
   * The carrier's own zone. The day columns are worked out in it, so anything
   * drawn against those columns has to be read in it too — or else say which
   * clock it is in instead.
   */
  timezone: string;
  trucks: BoardTruck[];
  unassigned: LoadRow[];
  /** Who can be put on a load, for the assign form. */
  /**
   * Who the dispatch rule suggested for each load waiting, so the assign form
   * starts there rather than on whoever is first in the list (found in
   * review, 22 December 2026).
   */
  suggestedFor: Record<string, { driverId: string | null; truckId: string | null }>;
  /** hold: why they should not go out, or null (src/domain/road-ready.ts). */
  drivers: { id: string; name: string; hold: string | null }[];
  trucksForAssigning: { id: string; unit: string; hold: string | null }[];
};

export function addDays(date: string, days: number): string {
  const when = new Date(`${date}T00:00:00Z`);
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

function dayLabel(date: string, isToday: boolean): string {
  const at = new Date(`${date}T00:00:00Z`);
  // "Mon 14": Intl puts the day first ("14 Mon") when given both parts.
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(at);
  const label = `${weekday} ${at.getUTCDate()}`;
  return isToday ? `${label} · today` : label;
}

/** Which day column a moment falls in, or null if it is outside the window. */
function columnFor(iso: string | null, days: BoardDay[], timezone: string): number | null {
  if (iso === null) return null;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(iso));
  const index = days.findIndex((day) => day.date === date);
  return index === -1 ? null : index + 1;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A first day the screen asked for, if it is a real date; else today. */
function firstDay(asked: string | undefined, today: string): string {
  if (asked === undefined || !DAY.test(asked)) return today;
  const parsed = new Date(`${asked}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== asked ? today : asked;
}

/** "Dec 23 12:00", in the office's zone, for a block's narrow title. */
function shortWhen(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  })
    .format(new Date(iso))
    .replace(',', '');
}

export async function board(ctx: Ctx, opts: { from?: string } = {}): Promise<Board> {
  const { data: company, error: companyError } = await ctx.db
    .from('companies')
    .select('timezone')
    .eq('id', ctx.companyId)
    .single();
  if (companyError) fail(companyError, 'This company could not be read.');

  const timezone = company.timezone;
  const today = todayInZone(timezone);
  const start = firstDay(opts.from, today);

  const days: BoardDay[] = Array.from({ length: BOARD_DAYS }, (_, index) => {
    const date = addDays(start, index);
    return { date, label: dayLabel(date, date === today), today: date === today };
  });

  const [loads, trucks, drivers, suggested, whereabouts, holds] = await Promise.all([
    listLoads(ctx),
    ctx.db
      .from('trucks')
      .select('id, unit_number, owner_driver_id')
      .eq('company_id', ctx.companyId)
      .eq('status', 'active')
      .is('archived_at', null)
      .order('unit_number', { ascending: true }),
    ctx.db
      .from('drivers')
      .select('id, name')
      .eq('company_id', ctx.companyId)
      .eq('status', 'active')
      .is('archived_at', null)
      .order('name', { ascending: true }),
    // The dispatch rule's open cards, so the board can show what it suggested
    // as a dashed block — the same suggestion, in the place a dispatcher is
    // already looking.
    ctx.db
      .from('suggestions')
      .select('subject_id, action_params')
      .eq('company_id', ctx.companyId)
      .eq('type', 'load.booked')
      .eq('status', 'open'),
    lastSeenByDriver(ctx),
    // What would stop a driver or truck going out (src/domain/road-ready.ts),
    // so the assign form can say so before anybody presses the button.
    holdsFor(ctx.db, ctx.companyId, today),
  ]);

  if (trucks.error) fail(trucks.error, 'The trucks could not be read.');
  if (suggested.error) fail(suggested.error, 'The suggestions could not be read.');
  if (drivers.error) fail(drivers.error, 'The drivers could not be read.');

  const driverName = new Map(drivers.data.map((row) => [row.id, row.name] as const));

  /** Which truck the rule suggested for each load still waiting. */
  const suggestedTruck = new Map<string, string>();
  const suggestedFor: Board['suggestedFor'] = {};
  for (const card of suggested.data) {
    const params = card.action_params as { driverId?: unknown; truckId?: unknown } | null;
    if (card.subject_id === null) continue;
    if (typeof params?.truckId === 'string') suggestedTruck.set(card.subject_id, params.truckId);
    suggestedFor[card.subject_id] = {
      driverId: typeof params?.driverId === 'string' ? params.driverId : null,
      truckId: typeof params?.truckId === 'string' ? params.truckId : null,
    };
  }
  const last = days[days.length - 1];

  // Where a load ends on the board: its last delivery time, or, with none on
  // it, an estimate from its pickup and miles — never "the end of the week".
  // The truck is busy until the later of the deadline and when it will
  // actually get there: a load that will run past its deadline still has the
  // truck until it arrives.
  const endOf = (load: LoadRow): string | null => {
    const projected = load.outlook.stops.at(-1)?.eta ?? null;
    const known = load.lastDeliveryAt;
    if (known !== null && projected !== null) return known > projected ? known : projected;
    return known ?? projected ?? estimatedDeliveryAt(load.firstPickupAt, load.totalMiles);
  };

  // A load is on the board if any part of it falls in the window.
  const inWindow = (load: LoadRow): boolean => {
    if (load.status === 'cancelled') return false;
    const from = columnFor(load.firstPickupAt, days, timezone);
    const to = columnFor(endOf(load), days, timezone);
    if (from !== null || to !== null) return true;
    // Begun before this week and still going: still on its truck.
    // (By the dates on it: one with no delivery date that is not delivered
    // is still out there, however long the estimate said it would take.)
    if (stillRunningInto(load, `${days[0]?.date ?? start}T00:00:00Z`)) return true;
    // It may also straddle the whole window: picked up before, delivered after.
    return (
      load.firstPickupAt !== null &&
      (endOf(load) ?? '') > `${last?.date ?? start}T23:59:59Z` &&
      load.firstPickupAt < `${days[0]?.date ?? start}T00:00:00Z`
    );
  };

  const onBoard = loads.filter(inWindow);
  // Still to run, for the questions about now: who is driving, who needs one.
  const live = onBoard.filter((load) => load.status !== 'delivered');

  const todayColumn = days.findIndex((day) => day.date === today);

  /**
   * The last day a load covers on the board. Past the week: the last day. An
   * estimate that has already run out with the load still not delivered:
   * up to today, where it is still wanted, rather than the end of the week.
   */
  const endColumn = (load: LoadRow): number => {
    const end = endOf(load);
    const column = columnFor(end, days, timezone);
    if (column !== null) return column;
    if (end !== null && end < `${days[0]?.date ?? start}T00:00:00Z`) return todayColumn === -1 ? 1 : todayColumn + 1;
    return BOARD_DAYS;
  };
  const firstOpenDay =
    todayColumn !== -1 ? todayColumn + 1 : (days[0]?.date ?? today) > today ? 1 : BOARD_DAYS + 1;

  /** "Memphis → Atlanta": cities without their states, to fit a day column. */
  const town = (city: string | null, place: string | null): string =>
    city === null ? (place ?? '—') : city.replace(/, [A-Z]{2}$/, '');
  const lane = (load: LoadRow): string => `${town(load.fromCity, load.from)} → ${town(load.toCity, load.to)}`;

  const blocksFor = (truckId: string): BoardBlock[] => {
    const mine = onBoard.filter((load) => load.truckId === truckId);
    const blocks: BoardBlock[] = [];
    const covered = new Set<number>();

    for (const load of mine) {
      const from = columnFor(load.firstPickupAt, days, timezone) ?? 1;
      const to = endColumn(load);
      const startDay = Math.max(1, Math.min(from, to));
      const span = Math.max(1, Math.min(BOARD_DAYS - startDay + 1, Math.abs(to - from) + 1));

      for (let day = startDay; day < startDay + span; day += 1) covered.add(day);

      // Orange when a deadline is already gone, or will be at the truck's
      // pace (src/domain/deadline.ts) — a deadline that changes moves this.
      const trouble = deadlineTrouble(load.status, load.outlook);
      const overdue = trouble === 'late';
      const misses = trouble === 'misses' ? load.outlook.misses : null;

      blocks.push({
        loadId: load.id,
        kind: overdue || misses !== null ? 'late' : 'load',
        startDay,
        span,
        // Two short lines, because a week's day column is narrow: the number,
        // then where it goes or what is wrong. The customer is one click
        // away, in the panel the block opens.
        title: [
          `#${load.loadNumber}`,
          overdue
            ? 'late'
            : misses !== null
              ? `misses deadline ${shortWhen(misses.due, timezone)}`
              : load.status === 'delivered'
                ? 'delivered'
                : null,
          // Drawn to an estimate, and saying so: the date is still wanted.
          load.lastDeliveryAt === null && load.status !== 'delivered' ? 'no delivery date' : null,
        ]
          .filter((part) => part !== null)
          .join(' · '),
        detail: lane(load),
      });
    }

    // What the rule suggested for this truck, drawn dashed over the gap it
    // would fill. It is a suggestion, not a booking, and looks like one.
    for (const load of live) {
      if (load.driverId !== null) continue;
      if (suggestedTruck.get(load.id) !== truckId) continue;

      const from = columnFor(load.firstPickupAt, days, timezone) ?? 1;
      const to = endColumn(load);
      const startDay = Math.max(1, Math.min(from, to));
      const span = Math.max(1, Math.min(BOARD_DAYS - startDay + 1, Math.abs(to - from) + 1));

      for (let day = startDay; day < startDay + span; day += 1) covered.add(day);

      blocks.push({
        loadId: load.id,
        kind: 'suggested',
        startDay,
        span,
        title: `Suggested: #${load.loadNumber}`,
        detail: lane(load),
      });
    }

    // Whatever is left is a gap, and a gap is a truck earning nothing — which
    // is the thing a dispatcher is looking for on this screen. Only from today
    // on: an empty day last week is history, not an opening.
    let day = firstOpenDay;
    while (day <= BOARD_DAYS) {
      if (covered.has(day)) {
        day += 1;
        continue;
      }
      let span = 0;
      while (day + span <= BOARD_DAYS && !covered.has(day + span)) span += 1;
      blocks.push({
        loadId: null,
        kind: 'free',
        startDay: day,
        span,
        title: 'Available',
        detail: null,
      });
      day += span;
    }

    return blocks.sort((a, b) => a.startDay - b.startDay);
  };

  return {
    days,
    timezone,
    trucks: trucks.data.map((truck) => {
      const running = live.find((load) => load.truckId === truck.id && load.driverName !== null);
      const owner = truck.owner_driver_id === null ? null : driverName.get(truck.owner_driver_id);

      // Whose phone to believe for this truck: the driver on the load it is
      // running, or the owner-operator it belongs to when it is sitting.
      const drivingIt = live.find((load) => load.truckId === truck.id)?.driverId ?? null;
      const whose = drivingIt ?? truck.owner_driver_id;
      const place = whose === null ? undefined : whereabouts.get(whose);

      return {
        truckId: truck.id,
        unit: truck.unit_number,
        driver: running?.driverName ?? owner ?? 'No driver',
        seen: place === undefined ? null : seenWords(place.at, new Date()),
        blocks: blocksFor(truck.id),
      };
    }),
    // Every load waiting for a driver, not only those dated this week: one
    // whose pickup has passed still needs a driver, more urgently if anything.
    unassigned: loads
      .filter(needsADriver)
      .sort((a, b) => (a.firstPickupAt ?? '').localeCompare(b.firstPickupAt ?? '')),
    suggestedFor,
    drivers: drivers.data.map((row) => ({ id: row.id, name: row.name, hold: holds.get(row.id) ?? null })),
    trucksForAssigning: trucks.data.map((row) => ({
      id: row.id,
      unit: row.unit_number,
      hold: holds.get(row.id) ?? null,
    })),
  };
}
