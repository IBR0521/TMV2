import type { Task } from 'graphile-worker';
import {
  dueBand,
  dueOf,
  legacyMaintenanceCardKey,
  maintenanceCardKey,
  maintenanceCycle,
} from '../../src/domain/maintenance';
import { todayInZone } from '../../src/server/clock';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The daily check for services coming round (docs/spec/spec.md, Event catalog
 * — maintenance.due: "Daily job or odometer update · Service due by miles or
 * date · Suggest: create work order").
 *
 * Same shape as the compliance check next to it: the job decides *when* there
 * is something to say and worker/rules decides what the card says. It raises
 * an events row, so the record of what happened stays in one table.
 *
 * Three things keep it quiet:
 *  - the dedupe key carries the band, so "soon" and "due" are separate cards
 *    and neither is ever raised twice;
 *  - a card that already exists in any state is skipped, so one the office
 *    dismissed does not come back tomorrow morning;
 *  - a schedule with a work order already open is skipped entirely — the shop
 *    has it, and a reminder is no longer news.
 *
 * Today is read in each carrier's own zone, so an annual inspection due on
 * the 30th is due on their 30th.
 */
export type Candidate = {
  scheduleId: string;
  task: string;
  unitType: 'truck' | 'trailer';
  unitId: string;
  band: 'overdue' | 'due' | 'soon';
  words: string;
  /** The round this reminder is for: what the schedule counts from. */
  cycle: string;
  dedupeKey: string;
  /** The key this card had before the round was in it, and when the round began. */
  legacyKey: string;
  lastDoneOn: string | null;
};

type ScheduleRow = {
  id: string;
  unit_type: 'truck' | 'trailer';
  truck_id: string | null;
  trailer_id: string | null;
  task: string;
  interval_miles: number | null;
  interval_days: number | null;
  last_done_on: string | null;
  last_done_odometer: number | null;
};

export function candidatesFor(
  schedules: ScheduleRow[],
  odometers: Map<string, number | null>,
  booked: Set<string>,
  today: string,
): Candidate[] {
  const out: Candidate[] = [];

  for (const schedule of schedules) {
    if (booked.has(schedule.id)) continue;

    const unitId = schedule.truck_id ?? schedule.trailer_id;
    if (unitId === null) continue;

    const due = dueOf(
      {
        intervalMiles: schedule.interval_miles,
        intervalDays: schedule.interval_days,
        lastDoneOn: schedule.last_done_on,
        lastDoneOdometer: schedule.last_done_odometer,
      },
      { odometer: odometers.get(unitId) ?? null, today },
    );

    const band = dueBand(due);
    if (band === null) continue;

    // A schedule with nothing to count from is a setup problem, not news
    // every morning: the screen shows it, the card does not.
    if (due.by === 'never') continue;

    out.push({
      scheduleId: schedule.id,
      task: schedule.task,
      unitType: schedule.unit_type,
      unitId,
      band,
      words: due.label,
      cycle: maintenanceCycle(schedule.last_done_on, schedule.last_done_odometer),
      dedupeKey: maintenanceCardKey(
        schedule.id,
        maintenanceCycle(schedule.last_done_on, schedule.last_done_odometer),
        band,
      ),
      legacyKey: legacyMaintenanceCardKey(schedule.id, band),
      lastDoneOn: schedule.last_done_on,
    });
  }

  return out;
}

/**
 * The candidates with no card yet. A card in any state counts, so one the
 * office dismissed does not come back tomorrow. A card with the old key (no
 * round in it) counts only if it was raised in this round: raised before the
 * service it counts from, it was about the last one.
 */
export function notYetRaised(
  candidates: Candidate[],
  existing: { dedupe_key: string; created_at: string }[],
): Candidate[] {
  const byKey = new Map(existing.map((row) => [row.dedupe_key, row.created_at] as const));

  return candidates.filter((candidate) => {
    if (byKey.has(candidate.dedupeKey)) return false;
    const legacy = byKey.get(candidate.legacyKey);
    if (legacy === undefined) return true;
    if (candidate.lastDoneOn === null) return false;
    return legacy.slice(0, 10) < candidate.lastDoneOn;
  });
}

export const checkMaintenanceDue: Task = async (_payload, helpers) => {
  const db = serviceDb();

  const { data: companies, error: companiesError } = await everyRow((from, to) =>
    db.from('companies').select('id, timezone').is('archived_at', null).order('id', { ascending: true }).range(from, to),
  );

  if (companiesError) throw new Error(`companies: ${companiesError.message}`);
  if (!companies || companies.length === 0) return;

  let raised = 0;

  for (const company of companies) {
    const [schedules, trucks, trailers, open] = await Promise.all([
      db
        .from('maintenance_schedules')
        .select('id, unit_type, truck_id, trailer_id, task, interval_miles, interval_days, last_done_on, last_done_odometer')
        .eq('company_id', company.id)
        .is('archived_at', null),
      db.from('trucks').select('id, unit_number, odometer_miles').eq('company_id', company.id),
      db.from('trailers').select('id, unit_number').eq('company_id', company.id),
      db
        .from('work_orders')
        .select('schedule_id')
        .eq('company_id', company.id)
        .in('status', ['planned', 'in_progress'])
        .not('schedule_id', 'is', null),
    ]);

    if (schedules.error) throw new Error(`maintenance_schedules: ${schedules.error.message}`);
    if (trucks.error) throw new Error(`trucks: ${trucks.error.message}`);
    if (trailers.error) throw new Error(`trailers: ${trailers.error.message}`);
    if (open.error) throw new Error(`work_orders: ${open.error.message}`);
    if (!schedules.data || schedules.data.length === 0) continue;

    const odometers = new Map<string, number | null>(
      (trucks.data ?? []).map((truck) => [truck.id, truck.odometer_miles] as const),
    );
    const names = new Map<string, string>([
      ...(trucks.data ?? []).map((truck) => [truck.id, `Unit ${truck.unit_number}`] as const),
      ...(trailers.data ?? []).map(
        (trailer) => [trailer.id, `Trailer ${trailer.unit_number}`] as const,
      ),
    ]);
    const booked = new Set(
      (open.data ?? [])
        .map((row) => row.schedule_id)
        .filter((id): id is string => id !== null),
    );

    const candidates = candidatesFor(
      schedules.data,
      odometers,
      booked,
      todayInZone(company.timezone),
    );
    if (candidates.length === 0) continue;

    const { data: already, error: alreadyError } = await db
      .from('suggestions')
      .select('dedupe_key, created_at')
      .eq('company_id', company.id)
      .in(
        'dedupe_key',
        candidates.flatMap((candidate) => [candidate.dedupeKey, candidate.legacyKey]),
      );

    if (alreadyError) throw new Error(`suggestions: ${alreadyError.message}`);

    const fresh = notYetRaised(candidates, already ?? []);

    for (const candidate of fresh) {
      const { data: event, error: eventError } = await db
        .from('events')
        .insert({
          company_id: company.id,
          type: 'maintenance.due',
          subject_type: candidate.unitType,
          subject_id: candidate.unitId,
          actor_type: 'system',
          job_queued: true,
          payload: {
            scheduleId: candidate.scheduleId,
            task: candidate.task,
            band: candidate.band,
            words: candidate.words,
            cycle: candidate.cycle,
            unitName: names.get(candidate.unitId) ?? 'A unit',
          },
        })
        .select('id')
        .single();

      if (eventError) throw new Error(`events: ${eventError.message}`);

      await helpers.addJob('process_event', {
        event_id: event.id,
        company_id: company.id,
        type: 'maintenance.due',
      });
      raised += 1;
    }
  }

  if (raised > 0) helpers.logger.info(`maintenance due: raised ${raised} event(s)`);
};
