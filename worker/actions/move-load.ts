import { moveTo, type LoadEffect, type LoadStatus } from '../../src/domain/load';
import { serviceDb } from '../db';

/**
 * Moving a load the way the office screen would.
 *
 * The same pure state machine decides it — src/domain/load.ts, the one place
 * that knows which move is allowed — so an automatic move can never do
 * something a dispatcher could not do by hand. What differs is only the
 * writing: the office writes through RLS with a session, and the worker writes
 * with the service-role key and narrows to one company itself.
 *
 * It refuses rather than forces. If the load has moved on since the event, the
 * conditional update changes nothing and says so, and the fact that it was
 * refused is the useful part: the office's own action came first.
 */
export type MoveResult = { moved: boolean; from: LoadStatus | null; because?: string };

export async function moveLoadAuto(
  companyId: string,
  loadId: string,
  to: LoadStatus,
): Promise<MoveResult> {
  const db = serviceDb();

  const { data: load, error } = await db
    .from('loads')
    .select('id, status, customer_id, driver_id, truck_id')
    .eq('company_id', companyId)
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw new Error(`loads: ${error.message}`);
  if (load === null) return { moved: false, from: null, because: 'that load is gone' };

  const [stops, charges] = await Promise.all([
    db.from('load_stops').select('type').eq('company_id', companyId).eq('load_id', loadId),
    db
      .from('load_charges')
      .select('amount_cents, bill_customer')
      .eq('company_id', companyId)
      .eq('load_id', loadId),
  ]);

  if (stops.error) throw new Error(`load_stops: ${stops.error.message}`);
  if (charges.error) throw new Error(`load_charges: ${charges.error.message}`);

  const from = load.status as LoadStatus;

  const move = moveTo(
    {
      status: from,
      hasCustomer: load.customer_id !== null,
      pickups: stops.data.filter((stop) => stop.type === 'pickup').length,
      deliveries: stops.data.filter((stop) => stop.type === 'delivery').length,
      billableCents: charges.data.reduce(
        (total, charge) => (charge.bill_customer ? total + charge.amount_cents : total),
        0,
      ),
      hasDriver: load.driver_id !== null,
      hasTruck: load.truck_id !== null,
    },
    to,
  );

  if (!move.ok) return { moved: false, from, because: move.because };

  // Spelled out rather than a Record, so a typo in an effect's field name is a
  // compile error and not a column that silently never gets written.
  type LoadPatch = {
    status: LoadStatus;
    booked_at?: string;
    dispatched_at?: string;
    delivered_at?: string;
    cancelled_at?: string;
  };

  const patch: LoadPatch = { status: move.status };
  const now = new Date().toISOString();

  for (const effect of move.effects as LoadEffect[]) {
    // An automatic move only ever goes forward, so stamping is the only effect
    // it can produce. Unassigning and TONU belong to a person cancelling a
    // load, and the state machine never asks for them on a forward move.
    if (effect.kind === 'stamp') patch[effect.field] = now;
  }

  const { data: changed, error: moveError } = await db
    .from('loads')
    .update(patch)
    .eq('company_id', companyId)
    .eq('id', loadId)
    .eq('status', from)
    .select('id');

  if (moveError) throw new Error(`loads update: ${moveError.message}`);

  if (changed === null || changed.length === 0) {
    return { moved: false, from, because: 'somebody moved it first' };
  }

  return { moved: true, from };
}
