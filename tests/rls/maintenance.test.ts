import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { listExpenses } from '@/server/services/costs';
import { accept } from '@/server/services/suggestions';
import {
  getWorkOrder,
  listSchedules,
  listWorkOrders,
  openFromSchedule,
  saveSchedule,
  saveWorkOrder,
  voidWorkOrder,
} from '@/server/services/maintenance';
import { candidatesFor, notYetRaised } from '../../worker/tasks/check-maintenance-due';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Maintenance against real rows: what is due, and what finishing a work order
 * does to the schedule, the truck and the money.
 *
 * docs/spec/screens.md, row 16. The arithmetic itself is checked in
 * tests/domain/maintenance.test.ts; this checks the three things only the
 * database can get wrong — the schedule rolling forward, the odometer
 * catching up, and the cost landing in expenses exactly once.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let truckId: string;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Shop');
  const person = carrier.people.owner;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: carrier.companyId,
    role: 'owner',
    driverId: null,
  };

  const { data: truck } = await admin
    .from('trucks')
    .insert({ company_id: carrier.companyId, unit_number: '451', odometer_miles: 520_000 })
    .select('id')
    .single();

  truckId = truck!.id;

  // The fixture carrier comes with a schedule and a work order of its own;
  // these tests count their own rows.
  await admin.from('work_orders').delete().eq('company_id', carrier.companyId);
  await admin.from('maintenance_schedules').delete().eq('company_id', carrier.companyId);
  await admin.from('expenses').delete().eq('company_id', carrier.companyId);
});

describe('schedules', () => {
  it('refuses a schedule that never comes round', async () => {
    await expect(
      saveSchedule(ctx, {
        unitType: 'truck',
        unitId: truckId,
        task: 'Oil change',
        intervalMiles: null,
        intervalDays: null,
        lastDoneOn: null,
        lastDoneOdometer: null,
      }),
    ).rejects.toThrow(/how often/i);
  });

  it('works out what is due from the truck own reading', async () => {
    await saveSchedule(ctx, {
      unitType: 'truck',
      unitId: truckId,
      task: 'Oil change',
      intervalMiles: 25_000,
      intervalDays: null,
      lastDoneOn: '2026-08-01',
      lastDoneOdometer: 500_000,
    });

    const schedule = (await listSchedules(ctx))[0]!;

    // Due at 525,000, truck reads 520,000.
    expect(schedule.task).toBe('Oil change');
    expect(schedule.unit).toBe('451');
    expect(schedule.odometer).toBe(520_000);
    expect(schedule.due.milesLeft).toBe(5_000);
    expect(schedule.due.state).toBe('ok');
  });

  it('puts the worst first', async () => {
    await saveSchedule(ctx, {
      unitType: 'truck',
      unitId: truckId,
      task: 'DOT annual inspection',
      intervalMiles: null,
      intervalDays: 365,
      lastDoneOn: '2025-06-01',
      lastDoneOdometer: null,
    });

    const schedules = await listSchedules(ctx);
    expect(schedules.map((row) => row.task)).toEqual(['DOT annual inspection', 'Oil change']);
    expect(schedules[0]!.due.state).toBe('overdue');
  });
});

describe('a work order, start to finish', () => {
  it('opens one from the schedule, and only one', async () => {
    const oil = (await listSchedules(ctx))[1]!;
    expect(oil.task).toBe('Oil change');

    const first = await openFromSchedule(ctx, oil.id);
    const second = await openFromSchedule(ctx, oil.id);
    expect(second).toBe(first);

    const open = await listWorkOrders(ctx, 'open');
    expect(open).toHaveLength(1);
    expect(open[0]!.description).toBe('Oil change');
    expect(open[0]!.status).toBe('planned');
    // It took the truck's reading with it, so the shop has a number to beat.
    expect(open[0]!.odometerMiles).toBe(520_000);

    // And the screen now says so instead of offering a second one.
    const again = (await listSchedules(ctx))[1]!;
    expect(again.openWorkOrderId).toBe(first);
  });

  it('rolls the schedule forward, moves the odometer, and posts the cost once', async () => {
    const order = (await listWorkOrders(ctx, 'open'))[0]!;

    // "Service due" on Today for this schedule, in today's key and the old
    // one, and a card about another schedule that has nothing to do with it.
    const inspection = (await listSchedules(ctx)).find((row) => row.task === 'DOT annual inspection')!;
    const cards = await admin
      .from('suggestions')
      .insert(
        [
          `maintenance.due:${order.scheduleId}:2026-08-01@500000:due`,
          `maintenance.due:${order.scheduleId}:overdue`,
          `maintenance.due:${inspection.id}:2025-06-01@-:overdue`,
        ].map((key) => ({
          company_id: carrier.companyId,
          type: 'maintenance.due',
          title: 'Unit 451 · a service',
          dedupe_key: key,
          action_name: 'open_work_order',
          action_params: {},
        })),
      )
      .select('id, dedupe_key');
    expect(cards.error).toBeNull();

    await saveWorkOrder(ctx, {
      id: order.id,
      unitType: 'truck',
      unitId: truckId,
      scheduleId: order.scheduleId,
      description: 'Oil change and filters',
      status: 'done',
      vendor: 'Memphis Truck Centre',
      costCents: 86_000,
      odometerMiles: 525_400,
      openedOn: order.openedOn,
      completedOn: '2026-11-28',
      note: null,
    });

    // 1. The schedule starts again from this service: next at 550,400.
    const oil = (await listSchedules(ctx)).find((row) => row.task === 'Oil change')!;
    expect(oil.lastDoneOn).toBe('2026-11-28');
    expect(oil.lastDoneOdometer).toBe(525_400);
    expect(oil.odometer).toBe(525_400);
    expect(oil.due.milesLeft).toBe(25_000);
    expect(oil.openWorkOrderId).toBeNull();

    // 1b. Its cards on Today are down; the other schedule's card is not.
    const { data: cardsAfter } = await admin
      .from('suggestions')
      .select('dedupe_key, status')
      .in('id', cards.data!.map((card) => card.id));
    const status = new Map(cardsAfter!.map((row) => [row.dedupe_key, row.status] as const));
    expect(status.get(`maintenance.due:${order.scheduleId}:2026-08-01@500000:due`)).toBe('accepted');
    expect(status.get(`maintenance.due:${order.scheduleId}:overdue`)).toBe('accepted');
    expect(status.get(`maintenance.due:${inspection.id}:2025-06-01@-:overdue`)).toBe('open');

    // 2. The truck's own reading caught up.
    const { data: truck } = await admin
      .from('trucks')
      .select('odometer_miles')
      .eq('id', truckId)
      .single();
    expect(truck!.odometer_miles).toBe(525_400);

    // 3. The money is in expenses, under repair, against the truck.
    const expenses = await listExpenses(ctx);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]!.category).toBe('repair');
    expect(expenses[0]!.amountCents).toBe(86_000);
    expect(expenses[0]!.unit).toBe('451');
    expect(expenses[0]!.spentOn).toBe('2026-11-28');

    // Saving it done again corrects the one expense rather than posting a
    // second: a truck must not look twice as expensive as it was.
    const finished = await getWorkOrder(ctx, order.id);
    await saveWorkOrder(ctx, {
      id: order.id,
      unitType: 'truck',
      unitId: truckId,
      scheduleId: finished!.scheduleId,
      description: 'Oil change and filters',
      status: 'done',
      vendor: 'Memphis Truck Centre',
      costCents: 91_000,
      odometerMiles: 525_400,
      openedOn: finished!.openedOn,
      completedOn: '2026-11-28',
      note: 'Air filter as well',
    });

    const after = await listExpenses(ctx);
    expect(after).toHaveLength(1);
    expect(after[0]!.amountCents).toBe(91_000);
  });

  it('refuses a finished work order with no day on it', async () => {
    await expect(
      saveWorkOrder(ctx, {
        unitType: 'truck',
        unitId: truckId,
        scheduleId: null,
        description: 'New steer tyres',
        status: 'done',
        vendor: null,
        costCents: 120_000,
        odometerMiles: null,
        openedOn: '2026-11-28',
        completedOn: null,
        note: null,
      }),
    ).rejects.toThrow(/day the work was finished/i);
  });

  it('takes the cost back out when the work order is voided', async () => {
    const id = await saveWorkOrder(ctx, {
      unitType: 'truck',
      unitId: truckId,
      scheduleId: null,
      description: 'New steer tyres',
      status: 'done',
      vendor: 'Loves',
      costCents: 120_000,
      odometerMiles: null,
      openedOn: '2026-11-28',
      completedOn: '2026-11-29',
      note: null,
    });

    expect(await listExpenses(ctx)).toHaveLength(2);

    await voidWorkOrder(ctx, id);

    const left = await listExpenses(ctx);
    expect(left).toHaveLength(1);
    expect(left[0]!.amountCents).toBe(91_000);

    // Voided, not deleted: the record is still there.
    const voided = await getWorkOrder(ctx, id);
    expect(voided!.status).toBe('void');
    await expect(voidWorkOrder(ctx, id)).rejects.toThrow(/already void/i);
  });
});

describe('the daily check', () => {
  it('raises nothing for a schedule the shop already has', async () => {
    const schedules = await listSchedules(ctx);
    const inspection = schedules.find((row) => row.task === 'DOT annual inspection')!;

    const rows = [
      {
        id: inspection.id,
        unit_type: 'truck' as const,
        truck_id: truckId,
        trailer_id: null,
        task: inspection.task,
        interval_miles: null,
        interval_days: 365,
        last_done_on: '2025-06-01',
        last_done_odometer: null,
      },
    ];

    const odometers = new Map<string, number | null>([[truckId, 525_400]]);

    expect(candidatesFor(rows, odometers, new Set(), '2026-11-30')).toHaveLength(1);
    expect(candidatesFor(rows, odometers, new Set([inspection.id]), '2026-11-30')).toHaveLength(0);
  });

  it('bands the card so the same state is never suggested twice', () => {
    const rows = [
      {
        id: '11111111-1111-1111-1111-111111111111',
        unit_type: 'truck' as const,
        truck_id: truckId,
        trailer_id: null,
        task: 'Oil change',
        interval_miles: 25_000,
        interval_days: null,
        last_done_on: '2026-08-01',
        last_done_odometer: 500_000,
      },
    ];

    const soon = candidatesFor(rows, new Map([[truckId, 523_400]]), new Set(), '2026-11-30');
    expect(soon[0]!.band).toBe('soon');
    expect(soon[0]!.dedupeKey).toBe(`maintenance.due:${rows[0]!.id}:2026-08-01@500000:soon`);

    const due = candidatesFor(rows, new Map([[truckId, 524_900]]), new Set(), '2026-11-30');
    expect(due[0]!.band).toBe('due');
    expect(due[0]!.dedupeKey).toBe(`maintenance.due:${rows[0]!.id}:2026-08-01@500000:due`);

    const quiet = candidatesFor(rows, new Map([[truckId, 505_000]]), new Set(), '2026-11-30');
    expect(quiet).toHaveLength(0);
  });

  // Found while filming: the key had no round in it, so after the first
  // service a schedule was never reminded about again.
  it('reminds again in the next round, but never twice in one', () => {
    const rows = [
      {
        id: '33333333-3333-3333-3333-333333333333',
        unit_type: 'truck' as const,
        truck_id: truckId,
        trailer_id: null,
        task: 'Oil change',
        interval_miles: 25_000,
        interval_days: null,
        last_done_on: '2026-08-01',
        last_done_odometer: 500_000,
      },
    ];
    const first = candidatesFor(rows, new Map([[truckId, 524_900]]), new Set(), '2026-11-30');

    // Done in November: the next round's "due" is a new key.
    const nextRound = candidatesFor(
      [{ ...rows[0]!, last_done_on: '2026-11-28', last_done_odometer: 525_400 }],
      new Map([[truckId, 550_300]]),
      new Set(),
      '2027-03-01',
    );
    expect(nextRound[0]!.band).toBe('due');
    expect(nextRound[0]!.dedupeKey).not.toBe(first[0]!.dedupeKey);

    // A card already raised (or dismissed) this round is not raised again.
    expect(notYetRaised(first, [{ dedupe_key: first[0]!.dedupeKey, created_at: '2026-11-30T12:00:00Z' }])).toEqual([]);
    expect(notYetRaised(nextRound, [{ dedupe_key: first[0]!.dedupeKey, created_at: '2026-11-30T12:00:00Z' }])).toHaveLength(1);
  });

  it('counts a card with the old key only in the round it was raised in', () => {
    const rows = [
      {
        id: '44444444-4444-4444-4444-444444444444',
        unit_type: 'truck' as const,
        truck_id: truckId,
        trailer_id: null,
        task: 'Oil change',
        interval_miles: 25_000,
        interval_days: null,
        last_done_on: '2026-08-01',
        last_done_odometer: 500_000,
      },
    ];
    const due = candidatesFor(rows, new Map([[truckId, 524_900]]), new Set(), '2026-11-30');
    const legacy = `maintenance.due:${rows[0]!.id}:due`;

    // Raised after the service it counts from: this round's, still counts.
    expect(notYetRaised(due, [{ dedupe_key: legacy, created_at: '2026-11-20T08:00:00Z' }])).toEqual([]);
    // Raised before it: about the last round, so this one gets its own card.
    expect(notYetRaised(due, [{ dedupe_key: legacy, created_at: '2026-07-20T08:00:00Z' }])).toHaveLength(1);
  });

  it('says nothing about a schedule with nothing to count from', () => {
    const rows = [
      {
        id: '22222222-2222-2222-2222-222222222222',
        unit_type: 'truck' as const,
        truck_id: truckId,
        trailer_id: null,
        task: 'Greasing',
        interval_miles: 10_000,
        interval_days: null,
        last_done_on: null,
        last_done_odometer: null,
      },
    ];

    expect(candidatesFor(rows, new Map([[truckId, 525_400]]), new Set(), '2026-11-30')).toEqual([]);
  });
});

describe('the card on Today', () => {
  it('opens the work order the rule offered, through the clicking user', async () => {
    const inspection = (await listSchedules(ctx)).find(
      (row) => row.task === 'DOT annual inspection',
    )!;

    const card = await admin
      .from('suggestions')
      .insert({
        company_id: carrier.companyId,
        type: 'maintenance.due',
        title: 'Unit 451: DOT annual inspection — overdue by 6 days',
        dedupe_key: `maintenance.due:${inspection.id}:overdue`,
        action_name: 'open_work_order',
        action_params: { scheduleId: inspection.id },
      })
      .select('id')
      .single();

    await accept(ctx, card.data!.id);

    const opened = (await listWorkOrders(ctx, 'open')).find(
      (row) => row.scheduleId === inspection.id,
    );

    expect(opened).toBeDefined();
    expect(opened!.description).toBe('DOT annual inspection');
    expect(opened!.status).toBe('planned');
  });
});

describe('another carrier', () => {
  it('cannot see this one shop work', async () => {
    const other = await createCarrier(admin, 'Rivalshop');
    const theirs = other.people.owner;

    const { data } = await theirs.db
      .from('work_orders')
      .select('id')
      .eq('company_id', carrier.companyId);

    expect(data ?? []).toEqual([]);

    const { error } = await theirs.db.from('maintenance_schedules').insert({
      company_id: carrier.companyId,
      unit_type: 'truck',
      truck_id: truckId,
      task: 'Nothing to do with them',
      interval_miles: 1_000,
    });

    expect(error).not.toBeNull();
  });
});
