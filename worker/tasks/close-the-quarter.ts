import type { Task } from 'graphile-worker';
import { previousQuarter, quarterIsOver, quarterLabel } from '../../src/domain/ifta';
import { todayInZone } from '../../src/server/clock';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The quarter closing, and the IFTA draft that follows it.
 *
 * docs/spec/spec.md, Event catalog — quarter.closed: "Daily job, first day of
 * a quarter. IFTA draft generated. Suggest: review and export."
 *
 * It runs daily and does nothing on the other eighty-nine days: the quarter
 * that has just ended either has a draft already or gets one. The draft is
 * built by the office service through a service-role client, so the same code
 * builds it here and when somebody presses the button.
 */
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

    // Nothing to file a return from: a carrier with no miles and no fuel in
    // three months should not get a card about a quarter.
    const { from, to } = {
      from: `${quarter.year}-${String((quarter.quarter - 1) * 3 + 1).padStart(2, '0')}-01`,
      to: `${quarter.year}-${String(quarter.quarter * 3).padStart(2, '0')}-31`,
    };

    const { count: fuelRows } = await db
      .from('fuel_purchases')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', company.id)
      .gte('bought_on', from)
      .lte('bought_on', to);

    const { count: milesRows } = await db
      .from('load_state_miles')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', company.id);

    if ((fuelRows ?? 0) === 0 && (milesRows ?? 0) === 0) continue;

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
