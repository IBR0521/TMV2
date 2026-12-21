import { describe, expect, it } from 'vitest';
import { maintenanceDueRule } from '../../worker/rules/maintenance-due';
import { cardsIn, type WorkerEvent } from '../../worker/rules/types';

/**
 * The "Service due" card. The daily job (worker/tasks/check-maintenance-due.ts)
 * decides when; this decides what it says and its key, which has to be the
 * key the job checked, or a card is raised every morning.
 */
const SCHEDULE = '00000000-0000-0000-0000-0000000000a1';

const event = (payload: Record<string, unknown>): WorkerEvent => ({
  id: '00000000-0000-0000-0000-0000000000e9',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'maintenance.due',
  subjectType: 'truck',
  subjectId: '00000000-0000-0000-0000-0000000000t1',
  payload,
  occurredAt: '2026-12-21T11:45:00Z',
});

describe('the Service due card', () => {
  it('is keyed by the schedule, the round and the band, as the daily job checks it', () => {
    const [card] = cardsIn(
      maintenanceDueRule.handle(
        event({ scheduleId: SCHEDULE, task: 'Oil change', band: 'due', words: 'In 300 miles', unitName: 'Unit 131', cycle: '2026-08-01@500000' }),
      ),
    );

    expect(card?.dedupeKey).toBe(`maintenance.due:${SCHEDULE}:2026-08-01@500000:due`);
    expect(card?.title).toBe('Unit 131 · Oil change');
  });

  it('keeps the old key for an event raised before the round was in it', () => {
    const [card] = cardsIn(
      maintenanceDueRule.handle(event({ scheduleId: SCHEDULE, band: 'overdue', words: 'Overdue by 6 days' })),
    );

    expect(card?.dedupeKey).toBe(`maintenance.due:${SCHEDULE}:overdue`);
  });
});
