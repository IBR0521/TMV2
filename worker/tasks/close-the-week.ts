import type { Task } from 'graphile-worker';
import { weekContaining } from '../../src/domain/pay';
import { carrierPay, buildWeek, weekToBuild, type Books } from '../../src/server/services/settlements';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The week closing, and every driver's pay drafting itself.
 *
 * docs/spec/spec.md, Event catalog — week.closed: "Weekly job. Draft
 * settlements built from delivered loads. Auto draft, suggest: approve."
 * docs/spec/flows.md, flow 4: the Monday card.
 *
 * It runs every hour and builds nothing it has already built: the period is
 * worked out from each carrier's own clock, and a driver who already has a
 * settlement for it is left alone — the database says so too, with a unique
 * key on (company, driver, period start). So a carrier in Los Angeles and one
 * in New York each get their week at their own midnight without this job
 * knowing anything about either.
 *
 * The building itself is src/server/services/settlements.ts, which the office
 * also calls when it has just entered the miles that were missing. One
 * implementation: two of it would disagree about somebody's pay eventually.
 */
export const closeTheWeek: Task = async (payload, helpers) => {
  const db = serviceDb();

  const asked =
    payload !== null && typeof payload === 'object' && 'company_id' in payload
      ? String((payload as { company_id: unknown }).company_id)
      : null;

  // A particular week, when the office asked for one by day.
  const day =
    payload !== null && typeof payload === 'object' && 'day' in payload
      ? (payload as { day: unknown }).day
      : null;
  const askedDay = typeof day === 'string' ? day : null;

  // Asked for by one office: read that carrier only. On the hour: every one.
  const { data: companies, error } = await everyRow((from, to) => {
    let query = db.from('companies').select('id, timezone, week_closes_at_hour').is('archived_at', null);
    if (asked !== null) query = query.eq('id', asked);
    return query.order('id', { ascending: true }).range(from, to);
  });

  if (error) throw new Error(`companies: ${error.message}`);

  for (const company of companies ?? []) {
    // Asked for by one office: build that carrier and nobody else.
    if (asked !== null && company.id !== asked) continue;

    const books: Books = { db, companyId: company.id, userId: null };

    // On the schedule, wait until the carrier's own closing hour has passed.
    // Asked for by hand, build it now: somebody has just fixed the thing that
    // was wrong and wants to see it.
    if (asked === null) {
      const hourNow = Number(
        new Intl.DateTimeFormat('en-US', {
          timeZone: company.timezone,
          hour: '2-digit',
          hour12: false,
        }).format(new Date()),
      );

      if (Number.isFinite(hourNow) && hourNow < company.week_closes_at_hour) continue;
    }

    const period =
      askedDay === null
        ? await weekToBuild(books)
        : weekContaining(askedDay, (await carrierPay(books)).weekEndsOn);

    const week = await buildWeek(books, period, async (companyId) => {
      const { data, error: numbering } = await db.rpc('tm_next_settlement_number', {
        p_company_id: companyId,
      });

      if (numbering) throw new Error(`settlement number: ${numbering.message}`);
      return String(data);
    });

    if (week.built.length === 0) continue;

    // One card per carrier per week: "8 settlements ready, $14,230 total, 2
    // need a look" (flows.md, flow 4).
    const { data: event, error: eventError } = await db
      .from('events')
      .insert({
        company_id: company.id,
        type: 'week.closed',
        subject_type: 'company',
        subject_id: company.id,
        actor_type: 'system',
        job_queued: true,
        payload: {
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          periodLabel: week.periodLabel,
          settlements: week.built.length,
          totalNetCents: week.totalNetCents,
          needALook: week.needALook,
          dedupeKey: `week.closed:${company.id}:${period.periodStart}`,
        },
      })
      .select('id')
      .single();

    if (eventError) throw new Error(`events: ${eventError.message}`);

    await helpers.addJob('process_event', {
      event_id: event.id,
      company_id: company.id,
      type: 'week.closed',
    });

    helpers.logger.info(
      `week closed: ${week.built.length} settlement(s) for ${company.id} (${week.periodLabel})`,
    );
  }
};
