import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';
import { saveExpense, saveFuel } from './costs';
import { invoiceLoad } from './billing';
import { openFromSchedule } from './maintenance';
import { assign, moveLoad, saveCharge, setLoadMiles } from './loads';

/**
 * The Today inbox. The worker writes these rows; the office resolves them.
 *
 * Accepting a suggestion runs the same service the manual screen would run,
 * with the clicking user's ctx, so roles and RLS still apply (CLAUDE.md,
 * rule 4). Phase 1 has one rule and one acceptable action: acknowledge.
 */
export type Suggestion = {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  subjectType: string | null;
  subjectId: string | null;
  actionName: string | null;
  actionParams: Record<string, unknown>;
  createdAt: string;
};

type AcceptHandler = (ctx: Ctx, params: Record<string, unknown>) => Promise<void>;

/**
 * Accepting a card runs the same service the manual screen runs, with the
 * clicking user's ctx, so roles and RLS still apply (CLAUDE.md rule 4). Every
 * phase adds its own, pointing at a service that already exists.
 */
/** The truck that was on a load, so a receipt lands against the right one. */
async function truckOnLoad(ctx: Ctx, loadId: string): Promise<string | null> {
  const { data } = await ctx.db
    .from('loads')
    .select('truck_id')
    .eq('company_id', ctx.companyId)
    .eq('id', loadId)
    .maybeSingle();

  return data?.truck_id ?? null;
}

const ACCEPT_HANDLERS: Record<string, AcceptHandler> = {
  acknowledge: async () => {},

  /**
   * The maintenance card. It opens a planned work order against the schedule
   * and stops there: booking the shop takes a truck off next week's loads,
   * and that stays a decision somebody makes on purpose.
   */
  open_work_order: async (ctx, params) => {
    const scheduleId = typeof params.scheduleId === 'string' ? params.scheduleId : null;
    if (scheduleId === null) throw new ActionError('That suggestion is missing the schedule.');

    await openFromSchedule(ctx, scheduleId);
  },

  /**
   * The fuel-import card, for a carrier who would rather match their own
   * purchases than have it done for them. There is nothing for the office to
   * run here — matching is the worker's job and it has already queued — so
   * accepting the card asks for it again.
   */
  match_fuel_now: async (ctx) => {
    const { error } = await ctx.db.rpc('request_fuel_match');
    if (error) fail(error, 'The fuel could not be matched just now.');
  },

  /**
   * The dispatch suggestion. It puts the driver on the load and stops there:
   * dispatching is telling somebody to go, and that stays a decision a person
   * makes on purpose rather than a side effect of clearing a card.
   */
  assign_suggested_driver: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    const driverId = typeof params.driverId === 'string' ? params.driverId : null;
    const truckId = typeof params.truckId === 'string' ? params.truckId : null;

    if (loadId === null || driverId === null || truckId === null) {
      throw new ActionError('That suggestion is missing the driver or the truck.');
    }

    await assign(ctx, loadId, driverId, truckId, null);
  },

  /**
   * The in-transit card, for a carrier who set that rule to suggest rather
   * than auto. It runs the same service the automatic move runs, through the
   * clicking user's ctx, so the state machine and RLS both still apply.
   */
  move_load_in_transit: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) throw new ActionError('That suggestion is missing the load.');

    await moveLoad(ctx, loadId, 'in_transit');
  },

  /**
   * The delivered card, for a carrier who would rather say so themselves —
   * and for every carrier on a laptop with no reading key, where nothing
   * actually looked at the POD.
   */
  move_load_delivered: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) throw new ActionError('That suggestion is missing the load.');

    await moveLoad(ctx, loadId, 'delivered');
  },

  /**
   * The invoicing card, for a carrier who drafts invoices themselves rather
   * than letting the rule do it. Same service, their ctx.
   */
  draft_invoice_for_load: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) throw new ActionError('That suggestion is missing the load.');

    await invoiceLoad(ctx, loadId);
  },

  /**
   * The detention suggestion. It adds the line with the hours in its
   * description and no amount: the hours are what nobody can reconstruct a
   * week later, and the figure depends on a contract TruckMates does not hold.
   */
  add_detention_charge: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) throw new ActionError('That suggestion is missing the load.');

    const over = typeof params.overMinutes === 'number' ? params.overMinutes : 0;
    const where = typeof params.where === 'string' ? params.where : 'the dock';
    const hours = Math.floor(over / 60);
    const minutes = over % 60;
    const spelled = hours === 0 ? `${minutes} min` : minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;

    await saveCharge(ctx, {
      loadId,
      kind: 'detention',
      description: `${spelled} over free time at ${where}`,
      amountCents: 0,
      billCustomer: true,
      payDriver: false,
    });
  },

  /**
   * The lumper card (docs/build-plan.md, phase 5 step 8). One receipt, two
   * sides: bill_customer so it goes on the invoice, pay_driver so the driver
   * gets back what they handed over in cash. The amount is left at nothing on
   * purpose — the figure comes off the receipt, which is on the load for
   * whoever accepts this to read.
   *
   * The invoice follows by itself: a charge saved on a load that is already
   * on a draft invoice refreshes it (src/server/services/billing.ts).
   */
  /**
   * The receipt card (docs/spec/spec.md, Event catalog — document.uploaded
   * (receipt)). Accepting files what was read, as a fuel purchase if it has
   * gallons and a jurisdiction on it and an ordinary cost otherwise.
   *
   * It runs the same services the Costs screen runs, with the clicking
   * user's own session, so RLS and the checks apply exactly as they would if
   * somebody had typed it in.
   */
  file_receipt: async (ctx, params) => {
    const documentId = typeof params.documentId === 'string' ? params.documentId : null;
    const amountCents = typeof params.amountCents === 'number' ? params.amountCents : null;

    if (documentId === null || amountCents === null || amountCents <= 0) {
      throw new ActionError('That receipt has no amount on it to file.');
    }

    const boughtOn =
      typeof params.boughtOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.boughtOn)
        ? params.boughtOn
        : new Date().toISOString().slice(0, 10);

    const vendor = typeof params.vendor === 'string' ? params.vendor : null;
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    const driverId = typeof params.driverId === 'string' ? params.driverId : null;
    const state = typeof params.state === 'string' ? params.state.toUpperCase() : null;
    const gallons = typeof params.gallons === 'number' ? params.gallons : null;

    const truckId = loadId === null ? null : await truckOnLoad(ctx, loadId);

    if (params.kind === 'fuel' && gallons !== null && gallons > 0 && state !== null) {
      await saveFuel(ctx, {
        boughtOn,
        state,
        gallons,
        amountCents,
        truckId,
        driverId,
        loadId,
        vendor,
        reference: null,
        source: 'receipt',
        documentId,
      });
      return;
    }

    await saveExpense(ctx, {
      category: typeof params.category === 'string' ? (params.category as 'other') : 'other',
      spentOn: boughtOn,
      amountCents,
      vendor,
      note: null,
      truckId,
      driverId,
      loadId,
      documentId,
      // The driver photographed it, so they paid for it: that is what a
      // receipt in the app means. Somebody can change it on the Costs screen
      // if the card was paid some other way.
      reimburseDriver: driverId !== null,
      deductDriver: false,
    });
  },

  /**
   * The miles card. It writes what was offered onto the load, through the
   * same service the load screen uses — so the state machine, RLS and the
   * audit entry all apply exactly as if somebody had typed it.
   */
  set_load_miles: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    const miles = typeof params.miles === 'number' ? Math.round(params.miles) : null;

    if (loadId === null || miles === null || miles <= 0) {
      throw new ActionError('That suggestion is missing the load or the miles.');
    }

    await setLoadMiles(ctx, loadId, miles);
  },

  add_lumper_charge: async (ctx, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) throw new ActionError('That suggestion is missing the load.');

    const where = typeof params.where === 'string' ? params.where : null;
    const who = typeof params.who === 'string' ? params.who : null;

    const description = [
      'Lumper',
      where === null ? null : `at ${where}`,
      who === null ? null : `paid by ${who}`,
    ]
      .filter((part) => part !== null)
      .join(' ');

    await saveCharge(ctx, {
      loadId,
      kind: 'lumper',
      description,
      amountCents: 0,
      billCustomer: true,
      payDriver: true,
    });
  },
};

export async function listOpen(ctx: Ctx): Promise<Suggestion[]> {
  const { data, error } = await ctx.db
    .from('suggestions')
    .select('id, type, title, detail, subject_type, subject_id, action_name, action_params, created_at')
    .eq('company_id', ctx.companyId)
    .eq('status', 'open')
    .order('created_at', { ascending: false });

  if (error) fail(error, 'Today could not be read.');

  return data.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    detail: row.detail,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    actionName: row.action_name,
    actionParams: (row.action_params ?? {}) as Record<string, unknown>,
    createdAt: row.created_at,
  }));
}

export async function countOpen(ctx: Ctx): Promise<number> {
  const { count, error } = await ctx.db
    .from('suggestions')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', ctx.companyId)
    .eq('status', 'open');

  if (error) fail(error, 'Today could not be read.');
  return count ?? 0;
}

async function resolve(
  ctx: Ctx,
  suggestionId: string,
  status: 'accepted' | 'dismissed',
): Promise<Suggestion> {
  const { data, error } = await ctx.db
    .from('suggestions')
    .update({ status, resolved_at: new Date().toISOString(), resolved_by: ctx.userId })
    .eq('company_id', ctx.companyId)
    .eq('id', suggestionId)
    .eq('status', 'open')
    .select('id, type, title, detail, subject_type, subject_id, action_name, action_params, created_at')
    .maybeSingle();

  if (error) fail(error, 'That card could not be updated.');
  if (!data) throw new ActionError('Someone has already handled that card.');

  return {
    id: data.id,
    type: data.type,
    title: data.title,
    detail: data.detail,
    subjectType: data.subject_type,
    subjectId: data.subject_id,
    actionName: data.action_name,
    actionParams: (data.action_params ?? {}) as Record<string, unknown>,
    createdAt: data.created_at,
  };
}

/**
 * Take down the card for something that has now been done on its own screen.
 *
 * Some cards are not accepted, they are followed: a rate con card leads to the
 * review screen, because creating a load from a draft nobody looked at is
 * exactly what the review step exists to prevent. Once the load is made the
 * card has no job left, and the office should not have to tidy up after
 * itself.
 */
export async function clearCardFor(ctx: Ctx, dedupeKey: string): Promise<void> {
  const { error } = await ctx.db
    .from('suggestions')
    .update({ status: 'accepted', resolved_at: new Date().toISOString(), resolved_by: ctx.userId })
    .eq('company_id', ctx.companyId)
    .eq('dedupe_key', dedupeKey)
    .eq('status', 'open');

  if (error) fail(error, 'That card could not be updated.');
}

export async function dismiss(ctx: Ctx, suggestionId: string): Promise<void> {
  const suggestion = await resolve(ctx, suggestionId, 'dismissed');

  await audit.record(ctx, {
    action: 'suggestion.dismissed',
    subjectType: 'suggestion',
    subjectId: suggestion.id,
    before: { status: 'open', type: suggestion.type },
    after: { status: 'dismissed' },
  });
}

export async function accept(ctx: Ctx, suggestionId: string): Promise<void> {
  const { data: row, error } = await ctx.db
    .from('suggestions')
    .select('id, action_name, action_params')
    .eq('company_id', ctx.companyId)
    .eq('id', suggestionId)
    .eq('status', 'open')
    .maybeSingle();

  if (error) fail(error, 'That card could not be read.');
  if (!row) throw new ActionError('Someone has already handled that card.');

  const handler = row.action_name ? ACCEPT_HANDLERS[row.action_name] : undefined;
  if (!handler) {
    throw new ActionError('There is nothing to accept on that card yet.');
  }

  await handler(ctx, (row.action_params ?? {}) as Record<string, unknown>);
  const suggestion = await resolve(ctx, suggestionId, 'accepted');

  await audit.record(ctx, {
    action: 'suggestion.accepted',
    subjectType: 'suggestion',
    subjectId: suggestion.id,
    before: { status: 'open', type: suggestion.type },
    after: { status: 'accepted', action: row.action_name },
  });
}
