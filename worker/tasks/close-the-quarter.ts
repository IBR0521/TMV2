import type { Task } from 'graphile-worker';
import { previousQuarter, quarterIsOver, quarterLabel, quarterRange, type Quarter } from '../../src/domain/ifta';
import { todayInZone } from '../../src/server/clock';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The quarter closing, and the IFTA draft that follows it.
 *
 * docs/spec/spec.md, Event catalog — quarter.closed: "Daily job, first day of
 * a quarter. IFTA draft generated. Suggest: review and export."
 *
 * It runs daily and does nothing on the other eighty-nine days. When the
 * quarter that has just ended has no return yet, it raises the event, and the
 * card asks somebody to build one: the return is worked out when they press
 * Build on the IFTA screen, not here.
 */
/**
 * Whether a carrier has anything to file a return from for that quarter: a
 * carrier with no miles and no fuel in it should not get a card about it.
 * Both counted the way the IFTA screen builds the return
 * (src/server/services/ifta.ts): fuel bought in the quarter, and the state
 * miles of loads delivered in it.
 *
 * The miles used to be counted over every quarter, so a carrier that started
 * in October was asked for its Q3 return; and the quarter ran to the 31st,
 * which June and September do not have, so the fuel count failed quietly in
 * those two quarters and read as none.
 */
export async function somethingToFile(
  db: ReturnType<typeof serviceDb>,
  companyId: string,
  quarter: Quarter,
): Promise<boolean> {
  const { from, to } = quarterRange(quarter);

  const { count: fuelRows, error: fuelError } = await db
    .from('fuel_purchases')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .gte('bought_on', from)
    .lte('bought_on', to);

  if (fuelError) throw new Error(`fuel_purchases: ${fuelError.message}`);
  if ((fuelRows ?? 0) > 0) return true;

  const { count: milesRows, error: milesError } = await db
    .from('loads')
    .select('id, load_state_miles!inner(id)', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'delivered')
    .gte('delivered_at', `${from}T00:00:00Z`)
    .lte('delivered_at', `${to}T23:59:59Z`);

  if (milesError) throw new Error(`load_state_miles: ${milesError.message}`);
  return (milesRows ?? 0) > 0;
}

export const closeTheQuarter: Task = async (_payload, helpers) => {
  const db = serviceDb();

  const { data: companies, error } = await everyRow((from, to) =>
    db.from('companies').select('id, timezone').is('archived_at', null).order('id', { ascending: true }).range(from, to),
  );

  if (error) throw new Error(`companies: ${error.message}`);

  let raised = 0;

  for (const company of companies ?? []) {
    const today = todayInZone(company.timezone);
    const quarter = previousQuarter(today);

    // Only once it has actually ended, which on the first day of a quarter is
    // always true and on the others is checked rather than assumed.
    if (!quarterIsOver(quarter, today)) continue;

    const { data: already, error: existingError } = await db
      .from('ifta_reports')
      .select('id, status')
      .eq('company_id', company.id)
      .eq('year', quarter.year)
      .eq('quarter', quarter.quarter)
      .maybeSingle();

    if (existingError) throw new Error(`ifta_reports: ${existingError.message}`);
    if (already !== null) continue;

    if (!(await somethingToFile(db, company.id, quarter))) continue;

    const { data: event, error: eventError } = await db
      .from('events')
      .insert({
        company_id: company.id,
        type: 'quarter.closed',
        subject_type: 'company',
        subject_id: company.id,
        actor_type: 'system',
        job_queued: true,
        payload: {
          year: quarter.year,
          quarter: quarter.quarter,
          label: quarterLabel(quarter),
          dedupeKey: `quarter.closed:${company.id}:${quarter.year}-${quarter.quarter}`,
        },
      })
      .select('id')
      .single();

    if (eventError) throw new Error(`events: ${eventError.message}`);

    await helpers.addJob('process_event', {
      event_id: event.id,
      company_id: company.id,
      type: 'quarter.closed',
    });

    raised += 1;
  }

  if (raised > 0) helpers.logger.info(`quarter closed: ${raised} carrier(s)`);
};
