import type { SupabaseClient } from '@supabase/supabase-js';
import { expiryOf } from '@/domain/fleet';
import { dueOf } from '@/domain/maintenance';
import { holdOf, type PaperworkFact, type ServiceFact } from '@/domain/road-ready';
import type { Ctx } from '../context';
import { todayInZone } from '../clock';
import type { Database } from '../db/database.types';
import { fail } from '../db/errors';

/**
 * What holds each driver, truck and trailer of a company, keyed by its id.
 * Only the held ones are in the map. src/domain/road-ready.ts says what holds.
 *
 * Takes a client rather than a ctx because the worker asks too, for the
 * dispatch suggestion; on a screen it is the RLS client of the person looking.
 */
export async function holdsFor(
  db: SupabaseClient<Database>,
  companyId: string,
  today: string,
): Promise<Map<string, string>> {
  const [documents, schedules, trucks] = await Promise.all([
    db
      .from('compliance_documents')
      .select('kind, expires_on, driver_id, truck_id, trailer_id')
      .eq('company_id', companyId)
      .not('expires_on', 'is', null),
    db
      .from('maintenance_schedules')
      .select('task, truck_id, trailer_id, interval_miles, interval_days, last_done_on, last_done_odometer')
      .eq('company_id', companyId)
      .is('archived_at', null),
    db.from('trucks').select('id, odometer_miles').eq('company_id', companyId),
  ]);

  if (documents.error) throw new Error(`compliance documents: ${documents.error.message}`);
  if (schedules.error) throw new Error(`maintenance schedules: ${schedules.error.message}`);
  if (trucks.error) throw new Error(`trucks: ${trucks.error.message}`);

  const paperwork = new Map<string, PaperworkFact[]>();
  for (const row of documents.data) {
    const id = row.driver_id ?? row.truck_id ?? row.trailer_id;
    const expiry = expiryOf(row.expires_on, today);
    if (id === null || expiry === null) continue;
    paperwork.set(id, [...(paperwork.get(id) ?? []), { kind: row.kind, ...expiry }]);
  }

  const odometer = new Map(trucks.data.map((row) => [row.id, row.odometer_miles] as const));
  const services = new Map<string, ServiceFact[]>();
  for (const row of schedules.data) {
    const id = row.truck_id ?? row.trailer_id;
    if (id === null) continue;
    const due = dueOf(
      {
        intervalMiles: row.interval_miles,
        intervalDays: row.interval_days,
        lastDoneOn: row.last_done_on,
        lastDoneOdometer: row.last_done_odometer,
      },
      { odometer: row.truck_id === null ? null : (odometer.get(row.truck_id) ?? null), today },
    );
    services.set(id, [...(services.get(id) ?? []), { task: row.task, state: due.state, label: due.label }]);
  }

  const holds = new Map<string, string>();
  for (const id of new Set([...paperwork.keys(), ...services.keys()])) {
    const hold = holdOf(paperwork.get(id) ?? [], services.get(id) ?? []);
    if (hold !== null) holds.set(id, hold);
  }
  return holds;
}

/** The same, for the person looking, in their company's today. */
export async function companyHolds(ctx: Ctx): Promise<Map<string, string>> {
  const { data, error } = await ctx.db
    .from('companies')
    .select('timezone')
    .eq('id', ctx.companyId)
    .single();
  if (error) fail(error, 'This company could not be read.');

  return holdsFor(ctx.db, ctx.companyId, todayInZone(data.timezone));
}
