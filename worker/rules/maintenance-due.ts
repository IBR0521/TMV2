import { legacyMaintenanceCardKey, maintenanceCardKey } from '../../src/domain/maintenance';
import type { Rule } from './types';

/**
 * Phase 8a's rule: a card on Today when a service comes round
 * (docs/spec/spec.md, Event catalog — maintenance.due).
 *
 * The daily job decides *when* to raise the event; this decides *what the
 * card says*, and nothing else. Pure: event in, actions out.
 *
 * Accepting it opens a planned work order against the schedule, through the
 * same service the Maintenance screen calls with the clicking user's ctx
 * (CLAUDE.md rule 4). It does not book the shop or spend any money: a truck
 * out of service is a decision about next week's loads, and that stays a
 * person's to make.
 *
 * The dedupe key carries the band, so one schedule produces a card as it gets
 * close, a second when it is actually due, and a third if it goes past —
 * never two of any of them, however many mornings the job runs.
 */
type Payload = {
  scheduleId?: unknown;
  task?: unknown;
  band?: unknown;
  words?: unknown;
  unitName?: unknown;
  /** The round the card is for (src/domain/maintenance.ts). Absent on events raised before it existed. */
  cycle?: unknown;
};

const BANDS: readonly string[] = ['overdue', 'due', 'soon'];

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

export const maintenanceDueRule: Rule = {
  key: 'maintenance.due.work_order',
  handle: (event) => {
    const payload = event.payload as Payload;

    const scheduleId = typeof payload.scheduleId === 'string' ? payload.scheduleId : null;
    const band = BANDS.includes(String(payload.band)) ? String(payload.band) : 'due';
    const task = text(payload.task, 'A service');
    const unit = text(payload.unitName, 'A unit');
    const words = text(payload.words, 'is due');

    if (scheduleId === null) return [];

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: `${unit} · ${task}`,
        detail: band === 'overdue' ? `${words}. Book it in.` : `${words}. Open a work order to book it.`,
        dedupeKey:
          typeof payload.cycle === 'string' && payload.cycle !== ''
            ? maintenanceCardKey(scheduleId, payload.cycle, band)
            : legacyMaintenanceCardKey(scheduleId, band),
        subjectType: event.subjectType,
        subjectId: event.subjectId,
        actionName: 'open_work_order',
        actionParams: { scheduleId },
      },
    ];
  },
};
