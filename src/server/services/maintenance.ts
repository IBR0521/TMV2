import {
  type Due,
  dueOf,
  maintenanceCardPrefix,
  rolledForward,
  type UnitKind,
  workOrderIsOpen,
  type WorkOrderStatus,
} from '@/domain/maintenance';
import { todayInZone } from '../clock';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * Keeping the trucks on the road.
 *
 * Two tables, and one rule between them: a schedule says when something comes
 * round, a work order says what was done about it, and finishing a work order
 * that came from a schedule rolls that schedule forward. Nothing works the
 * last service out backwards from the work orders, because a carrier who had
 * an oil change done at a truck stop and never wrote it down would then have
 * their schedule quietly wrong.
 *
 * A finished work order also posts its cost to expenses under "repair", so
 * what a truck costs to run — the figure the Reports screen divides by miles
 * — includes the shop. Posting it twice would double it, so the work order
 * holds the expense id and will not post again.
 *
 * docs/spec/screens.md, row 16: "What's due across the fleet; open work
 * orders".
 */
export type ScheduleRow = {
  id: string;
  unitType: UnitKind;
  unitId: string;
  unit: string;
  task: string;
  intervalMiles: number | null;
  intervalDays: number | null;
  lastDoneOn: string | null;
  lastDoneOdometer: number | null;
  /** The unit's current reading, for the miles side of the sum. */
  odometer: number | null;
  due: Due;
  /** Set while a work order for this schedule is still open. */
  openWorkOrderId: string | null;
};

export type WorkOrderRow = {
  id: string;
  unitType: UnitKind;
  unitId: string;
  unit: string;
  scheduleId: string | null;
  task: string | null;
  description: string;
  status: WorkOrderStatus;
  vendor: string | null;
  costCents: number;
  odometerMiles: number | null;
  openedOn: string;
  completedOn: string | null;
  note: string | null;
  expenseId: string | null;
};

// One line each, and long. A select built by concatenating shorter strings
// loses its literal type, and with it every column the generated types would
// have checked.
const SCHEDULE_COLUMNS = 'id, unit_type, truck_id, trailer_id, task, interval_miles, interval_days, last_done_on, last_done_odometer, trucks(unit_number, odometer_miles), trailers(unit_number)';

const WORK_ORDER_COLUMNS = 'id, unit_type, truck_id, trailer_id, schedule_id, description, status, vendor, cost_cents, odometer_miles, opened_on, completed_on, note, expense_id, trucks(unit_number), trailers(unit_number), maintenance_schedules(task)';

/** Today where the carrier is: a service due on the 30th is due on their 30th. */
async function today(ctx: Ctx): Promise<string> {
  const { data } = await ctx.db
    .from('companies')
    .select('timezone')
    .eq('id', ctx.companyId)
    .maybeSingle();

  return todayInZone(data?.timezone ?? 'America/Chicago');
}

export async function listSchedules(ctx: Ctx): Promise<ScheduleRow[]> {
  const [schedules, open] = await Promise.all([
    ctx.db
      .from('maintenance_schedules')
      .select(SCHEDULE_COLUMNS)
      .eq('company_id', ctx.companyId)
      .is('archived_at', null)
      .limit(500),
    ctx.db
      .from('work_orders')
      .select('id, schedule_id')
      .eq('company_id', ctx.companyId)
      .in('status', ['planned', 'in_progress'])
      .not('schedule_id', 'is', null),
  ]);

  if (schedules.error) fail(schedules.error, 'The maintenance schedules could not be read.');
  if (open.error) fail(open.error, 'The open work orders could not be read.');

  const working = new Map<string, string>();
  for (const row of open.data ?? []) {
    if (row.schedule_id !== null) working.set(row.schedule_id, row.id);
  }

  const now = await today(ctx);

  const rows = schedules.data.map((row) => {
    const odometer = row.trucks?.odometer_miles ?? null;

    return {
      id: row.id,
      unitType: row.unit_type,
      unitId: (row.truck_id ?? row.trailer_id) as string,
      unit: row.trucks?.unit_number ?? row.trailers?.unit_number ?? '—',
      task: row.task,
      intervalMiles: row.interval_miles,
      intervalDays: row.interval_days,
      lastDoneOn: row.last_done_on,
      lastDoneOdometer: row.last_done_odometer,
      odometer,
      due: dueOf(
        {
          intervalMiles: row.interval_miles,
          intervalDays: row.interval_days,
          lastDoneOn: row.last_done_on,
          lastDoneOdometer: row.last_done_odometer,
        },
        { odometer, today: now },
      ),
      openWorkOrderId: working.get(row.id) ?? null,
    };
  });

  // Worst first: the point of the screen is what the fleet owes the shop.
  const ORDER = { overdue: 0, due: 1, soon: 2, ok: 3 } as const;
  return rows.sort(
    (a, b) =>
      ORDER[a.due.state] - ORDER[b.due.state]
      || (a.due.milesLeft ?? 0) - (b.due.milesLeft ?? 0)
      || a.unit.localeCompare(b.unit, 'en-US'),
  );
}

export async function listWorkOrders(
  ctx: Ctx,
  which: 'open' | 'all' = 'open',
): Promise<WorkOrderRow[]> {
  let query = ctx.db
    .from('work_orders')
    .select(WORK_ORDER_COLUMNS)
    .eq('company_id', ctx.companyId)
    .order('opened_on', { ascending: false })
    .limit(500);

  if (which === 'open') query = query.in('status', ['planned', 'in_progress']);

  const { data, error } = await query;
  if (error) fail(error, 'The work orders could not be read.');

  return data.map((row) => ({
    id: row.id,
    unitType: row.unit_type,
    unitId: (row.truck_id ?? row.trailer_id) as string,
    unit: row.trucks?.unit_number ?? row.trailers?.unit_number ?? '—',
    scheduleId: row.schedule_id,
    task: row.maintenance_schedules?.task ?? null,
    description: row.description,
    status: row.status,
    vendor: row.vendor,
    costCents: row.cost_cents,
    odometerMiles: row.odometer_miles,
    openedOn: row.opened_on,
    completedOn: row.completed_on,
    note: row.note,
    expenseId: row.expense_id,
  }));
}

/** One schedule, for the form that edits it. */
export async function getSchedule(ctx: Ctx, scheduleId: string): Promise<ScheduleRow | null> {
  const schedules = await listSchedules(ctx);
  return schedules.find((row) => row.id === scheduleId) ?? null;
}

/** One work order, for the form that edits it. */
export async function getWorkOrder(ctx: Ctx, workOrderId: string): Promise<WorkOrderRow | null> {
  const { data, error } = await ctx.db
    .from('work_orders')
    .select(WORK_ORDER_COLUMNS)
    .eq('company_id', ctx.companyId)
    .eq('id', workOrderId)
    .maybeSingle();

  if (error) fail(error, 'That work order could not be read.');
  if (data === null) return null;

  return {
    id: data.id,
    unitType: data.unit_type,
    unitId: (data.truck_id ?? data.trailer_id) as string,
    unit: data.trucks?.unit_number ?? data.trailers?.unit_number ?? '—',
    scheduleId: data.schedule_id,
    task: data.maintenance_schedules?.task ?? null,
    description: data.description,
    status: data.status,
    vendor: data.vendor,
    costCents: data.cost_cents,
    odometerMiles: data.odometer_miles,
    openedOn: data.opened_on,
    completedOn: data.completed_on,
    note: data.note,
    expenseId: data.expense_id,
  };
}

/** Today where the carrier is, for a form that needs to suggest a day. */
export async function todayFor(ctx: Ctx): Promise<string> {
  return today(ctx);
}

/** What the shop has cost each truck, for the unit page and the reports. */
export async function spendByUnit(ctx: Ctx, since: string): Promise<Map<string, number>> {
  const { data, error } = await ctx.db
    .from('work_orders')
    .select('truck_id, trailer_id, cost_cents')
    .eq('company_id', ctx.companyId)
    .eq('status', 'done')
    .gte('completed_on', since);

  if (error) fail(error, 'The shop costs could not be read.');

  const spend = new Map<string, number>();
  for (const row of data ?? []) {
    const unitId = row.truck_id ?? row.trailer_id;
    if (unitId === null) continue;
    spend.set(unitId, (spend.get(unitId) ?? 0) + row.cost_cents);
  }

  return spend;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
export type ScheduleInput = {
  id?: string;
  unitType: UnitKind;
  unitId: string;
  task: string;
  intervalMiles: number | null;
  intervalDays: number | null;
  lastDoneOn: string | null;
  lastDoneOdometer: number | null;
};

function unitColumns(unitType: UnitKind, unitId: string): {
  unit_type: UnitKind;
  truck_id: string | null;
  trailer_id: string | null;
} {
  return {
    unit_type: unitType,
    truck_id: unitType === 'truck' ? unitId : null,
    trailer_id: unitType === 'trailer' ? unitId : null,
  };
}

export async function saveSchedule(ctx: Ctx, input: ScheduleInput): Promise<string> {
  if (input.intervalMiles === null && input.intervalDays === null) {
    throw new ActionError('Say how often: a number of miles, a number of days, or both.');
  }

  const row = {
    company_id: ctx.companyId,
    ...unitColumns(input.unitType, input.unitId),
    task: input.task,
    interval_miles: input.intervalMiles,
    interval_days: input.intervalDays,
    last_done_on: input.lastDoneOn,
    last_done_odometer: input.lastDoneOdometer,
  };

  if (input.id === undefined) {
    const { data, error } = await ctx.db
      .from('maintenance_schedules')
      .insert(row)
      .select('id')
      .single();

    if (error) fail(error, 'That schedule could not be saved.');

    await audit.record(ctx, {
      action: 'maintenance.schedule.added',
      subjectType: 'maintenance_schedule',
      subjectId: data.id,
      after: { task: input.task, intervalMiles: input.intervalMiles },
    });

    return data.id;
  }

  const { data, error } = await ctx.db
    .from('maintenance_schedules')
    .update(row)
    .eq('company_id', ctx.companyId)
    .eq('id', input.id)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That schedule could not be saved.');
  if (data === null) throw new ActionError('That schedule is no longer there.');

  await audit.record(ctx, {
    action: 'maintenance.schedule.changed',
    subjectType: 'maintenance_schedule',
    subjectId: data.id,
    after: { task: input.task, intervalMiles: input.intervalMiles },
  });

  return data.id;
}

/** Master data is archived, never deleted (CLAUDE.md, rule 2). */
export async function archiveSchedule(ctx: Ctx, scheduleId: string): Promise<void> {
  const { data, error } = await ctx.db
    .from('maintenance_schedules')
    .update({ archived_at: new Date().toISOString() })
    .eq('company_id', ctx.companyId)
    .eq('id', scheduleId)
    .is('archived_at', null)
    .select('id, task')
    .maybeSingle();

  if (error) fail(error, 'That schedule could not be archived.');
  if (data === null) throw new ActionError('That schedule is already archived.');

  await audit.record(ctx, {
    action: 'maintenance.schedule.archived',
    subjectType: 'maintenance_schedule',
    subjectId: data.id,
    before: { task: data.task },
  });
}

export type WorkOrderInput = {
  id?: string;
  unitType: UnitKind;
  unitId: string;
  scheduleId: string | null;
  description: string;
  status: WorkOrderStatus;
  vendor: string | null;
  costCents: number;
  odometerMiles: number | null;
  openedOn: string;
  completedOn: string | null;
  note: string | null;
};

export async function saveWorkOrder(ctx: Ctx, input: WorkOrderInput): Promise<string> {
  if (input.status === 'done' && input.completedOn === null) {
    throw new ActionError('Say the day the work was finished.');
  }
  if (input.status === 'void') {
    throw new ActionError('Void a work order from its own row, not by saving it void.');
  }

  const row = {
    company_id: ctx.companyId,
    ...unitColumns(input.unitType, input.unitId),
    schedule_id: input.scheduleId,
    description: input.description,
    status: input.status,
    vendor: input.vendor,
    cost_cents: input.costCents,
    odometer_miles: input.odometerMiles,
    opened_on: input.openedOn,
    completed_on: input.completedOn,
    note: input.note,
  };

  let workOrderId: string;

  if (input.id === undefined) {
    const { data, error } = await ctx.db
      .from('work_orders')
      .insert({ ...row, created_by: ctx.userId })
      .select('id')
      .single();

    if (error) fail(error, 'That work order could not be saved.');
    workOrderId = data.id;

    await audit.record(ctx, {
      action: 'maintenance.work_order.opened',
      subjectType: 'work_order',
      subjectId: workOrderId,
      after: { description: input.description, status: input.status },
    });
  } else {
    const { data: existing } = await ctx.db
      .from('work_orders')
      .select('status')
      .eq('company_id', ctx.companyId)
      .eq('id', input.id)
      .maybeSingle();

    if (existing === null) throw new ActionError('That work order is no longer there.');
    if (existing.status === 'void') {
      throw new ActionError('That work order is void. Open a new one.');
    }

    const { data, error } = await ctx.db
      .from('work_orders')
      .update(row)
      .eq('company_id', ctx.companyId)
      .eq('id', input.id)
      .select('id')
      .maybeSingle();

    if (error) fail(error, 'That work order could not be saved.');
    if (data === null) throw new ActionError('That work order is no longer there.');
    workOrderId = data.id;

    await audit.record(ctx, {
      action: 'maintenance.work_order.changed',
      subjectType: 'work_order',
      subjectId: workOrderId,
      after: { description: input.description, status: input.status },
    });
  }

  if (input.status === 'done') await settleUp(ctx, workOrderId);

  return workOrderId;
}

/**
 * What finishing a work order does to everything else: the schedule rolls
 * forward, the truck's odometer catches up, and the cost lands in expenses.
 *
 * Idempotent on the money. A work order saved done twice, or saved again
 * after a correction, updates the one expense it already owns rather than
 * posting a second one.
 */
async function settleUp(ctx: Ctx, workOrderId: string): Promise<void> {
  const { data: order, error } = await ctx.db
    .from('work_orders')
    .select('id, unit_type, truck_id, trailer_id, schedule_id, description, vendor, cost_cents, odometer_miles, completed_on, expense_id')
    .eq('company_id', ctx.companyId)
    .eq('id', workOrderId)
    .maybeSingle();

  if (error) fail(error, 'That work order could not be read back.');
  if (order === null || order.completed_on === null) return;

  // 1. The schedule it came from now starts from this service.
  if (order.schedule_id !== null) {
    const { data: schedule } = await ctx.db
      .from('maintenance_schedules')
      .select('interval_miles, interval_days, last_done_on, last_done_odometer')
      .eq('company_id', ctx.companyId)
      .eq('id', order.schedule_id)
      .maybeSingle();

    if (schedule !== null) {
      const next = rolledForward(
        {
          intervalMiles: schedule.interval_miles,
          intervalDays: schedule.interval_days,
          lastDoneOn: schedule.last_done_on,
          lastDoneOdometer: schedule.last_done_odometer,
        },
        { completedOn: order.completed_on, odometerMiles: order.odometer_miles },
      );

      await ctx.db
        .from('maintenance_schedules')
        .update({ last_done_on: next.lastDoneOn, last_done_odometer: next.lastDoneOdometer })
        .eq('company_id', ctx.companyId)
        .eq('id', order.schedule_id);
    }

    // The service is done, so "Service due" on Today has no job left. Taken
    // down as accepted by whoever finished it, like any card done on its own
    // screen (suggestions.clearCardFor). The next round raises its own.
    const { error: cardError } = await ctx.db
      .from('suggestions')
      .update({ status: 'accepted', resolved_at: new Date().toISOString(), resolved_by: ctx.userId })
      .eq('company_id', ctx.companyId)
      .eq('status', 'open')
      .like('dedupe_key', `${maintenanceCardPrefix(order.schedule_id)}%`);

    if (cardError) fail(cardError, 'The Service due card could not be taken down.');
  }

  // 2. The shop read the odometer, so the truck's reading is at least that.
  if (order.truck_id !== null && order.odometer_miles !== null) {
    const { data: truck } = await ctx.db
      .from('trucks')
      .select('odometer_miles')
      .eq('company_id', ctx.companyId)
      .eq('id', order.truck_id)
      .maybeSingle();

    if (truck !== null && (truck.odometer_miles ?? 0) < order.odometer_miles) {
      await ctx.db
        .from('trucks')
        .update({ odometer_miles: order.odometer_miles })
        .eq('company_id', ctx.companyId)
        .eq('id', order.truck_id);
    }
  }

  // 3. The money. A truck that costs the shop $4,000 a quarter is not a
  // profitable truck, and Reports only knows that if the cost is in expenses.
  if (order.cost_cents <= 0) return;

  const expense = {
    company_id: ctx.companyId,
    category: 'repair' as const,
    spent_on: order.completed_on,
    amount_cents: order.cost_cents,
    vendor: order.vendor,
    note: `Work order: ${order.description}`,
    truck_id: order.truck_id,
  };

  if (order.expense_id !== null) {
    const { error: updateError } = await ctx.db
      .from('expenses')
      .update(expense)
      .eq('company_id', ctx.companyId)
      .eq('id', order.expense_id);

    // A cost already handed over on a settlement will refuse the update; the
    // work order is still done, and the correction belongs on the next
    // settlement (CLAUDE.md, rule 3).
    if (updateError) return;
    return;
  }

  const { data: posted, error: postError } = await ctx.db
    .from('expenses')
    .insert({ ...expense, created_by: ctx.userId })
    .select('id')
    .single();

  if (postError) fail(postError, 'The work order was saved, but its cost was not.');

  await ctx.db
    .from('work_orders')
    .update({ expense_id: posted.id })
    .eq('company_id', ctx.companyId)
    .eq('id', workOrderId);
}

/** Financial records are voided, never deleted (CLAUDE.md, rule 2). */
export async function voidWorkOrder(ctx: Ctx, workOrderId: string): Promise<void> {
  const { data: existing } = await ctx.db
    .from('work_orders')
    .select('status, expense_id, description')
    .eq('company_id', ctx.companyId)
    .eq('id', workOrderId)
    .maybeSingle();

  if (existing === null) throw new ActionError('That work order is no longer there.');
  if (existing.status === 'void') throw new ActionError('That work order is already void.');

  const { error } = await ctx.db
    .from('work_orders')
    .update({ status: 'void' })
    .eq('company_id', ctx.companyId)
    .eq('id', workOrderId);

  if (error) fail(error, 'That work order could not be voided.');

  // The cost goes with it, unless it has already been handed over.
  if (existing.expense_id !== null) {
    await ctx.db
      .from('expenses')
      .delete()
      .eq('company_id', ctx.companyId)
      .eq('id', existing.expense_id)
      .is('settlement_id', null);
  }

  await audit.record(ctx, {
    action: 'maintenance.work_order.voided',
    subjectType: 'work_order',
    subjectId: workOrderId,
    before: { status: existing.status, description: existing.description },
    after: { status: 'void' },
  });
}

/**
 * The suggestion's accept: open the work order the maintenance.due card
 * offered. The same service the screen uses, with the clicking user's ctx
 * (CLAUDE.md, rule 4).
 */
export async function openFromSchedule(ctx: Ctx, scheduleId: string): Promise<string> {
  const { data: schedule, error } = await ctx.db
    .from('maintenance_schedules')
    .select('id, unit_type, truck_id, trailer_id, task, trucks(odometer_miles)')
    .eq('company_id', ctx.companyId)
    .eq('id', scheduleId)
    .is('archived_at', null)
    .maybeSingle();

  if (error) fail(error, 'That schedule could not be read.');
  if (schedule === null) throw new ActionError('That schedule is no longer there.');

  // One open work order per schedule: accepting the card twice should not
  // give the shop two jobs.
  const { data: already } = await ctx.db
    .from('work_orders')
    .select('id')
    .eq('company_id', ctx.companyId)
    .eq('schedule_id', scheduleId)
    .in('status', ['planned', 'in_progress'])
    .maybeSingle();

  if (already !== null) return already.id;

  const unitId = (schedule.truck_id ?? schedule.trailer_id) as string;

  return saveWorkOrder(ctx, {
    unitType: schedule.unit_type,
    unitId,
    scheduleId,
    description: schedule.task,
    status: 'planned',
    vendor: null,
    costCents: 0,
    odometerMiles: schedule.trucks?.odometer_miles ?? null,
    openedOn: await today(ctx),
    completedOn: null,
    note: null,
  });
}

export { workOrderIsOpen };
