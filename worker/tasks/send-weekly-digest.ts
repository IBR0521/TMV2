import type { Task } from 'graphile-worker';
import { buildDigest, mostImportant, type Card, type WeekFacts } from '../../src/domain/digest';
import { AGING_BUCKETS } from '../../src/domain/invoice';
import { lastClosedWeek } from '../../src/domain/pay';
import { hourInZone, todayInZone, weekdayInZone } from '../../src/server/clock';
import { emailSender } from '../../src/server/email';
import { reports } from '../../src/server/services/reports';
import { booksFor } from '../books';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The Monday digest (docs/build-plan.md, phase 8 item 7: "Weekly owner digest
 * email every Monday: the week in numbers plus the 3 most important open
 * suggestions, built from templates (no AI)").
 *
 * It is not an event and raises none: nothing in the app changes because a
 * letter went out. The words are in src/domain/digest.ts; this gathers the
 * figures and addresses the envelope.
 *
 * The figures come from the Reports service — the same function the Reports
 * screen calls — so the email and the screen cannot disagree about what last
 * week made.
 *
 * Safe to run twice. Each company records the week it was last sent for, and
 * a company whose week is already covered is skipped, so a worker restarted
 * on a Monday morning does not send the same letter again.
 *
 * The week is the carrier's own: a fleet that closes its week on Friday gets
 * Friday's week, not the calendar's. So is the Monday: the job runs every
 * hour and writes to each carrier once it is Monday morning where they are,
 * rather than at one UTC hour that is Sunday teatime in half the country.
 */
/** Monday, and late enough that somebody is awake to read it. */
const DIGEST_WEEKDAY = 1;
const DIGEST_HOUR = 6;

const APP_URL = (): string => process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

/** Everything past due, across the aging buckets. */
export function overdueOf(owed: Record<string, number>): number {
  return AGING_BUCKETS.filter((bucket) => bucket !== 'current').reduce(
    (total, bucket) => total + (owed[bucket] ?? 0),
    0,
  );
}

export function owedOf(owed: Record<string, number>): number {
  return AGING_BUCKETS.reduce((total, bucket) => total + (owed[bucket] ?? 0), 0);
}

/**
 * One carrier's week, gathered.
 *
 * Separate from the job so a test can state a Monday and check the figures
 * against rows it put there itself, rather than waiting for one to come
 * round. Returns null when there is nobody to write to.
 */
export async function digestFor(
  company: { id: string; name: string; weekEndsOn: number },
  today: string,
): Promise<{ facts: WeekFacts; addresses: string[] } | null> {
  const db = serviceDb();
  const { periodStart, periodEnd } = lastClosedWeek(today, company.weekEndsOn);

  const owners = await db
    .from('memberships')
    .select('users(email)')
    .eq('company_id', company.id)
    .eq('role', 'owner')
    .eq('status', 'active');

  if (owners.error) throw new Error(`owners: ${owners.error.message}`);

  const addresses = [
    ...new Set(
      (owners.data ?? [])
        .map((row) => row.users?.email)
        .filter((email): email is string => typeof email === 'string' && email.trim() !== ''),
    ),
  ];

  // Nobody to write to. A carrier with no active owner has a bigger problem
  // than a missing email, and it is not this job's to solve.
  if (addresses.length === 0) return null;

  const week = await reports(booksFor(company.id), periodStart, periodEnd);

  const [invoiced, collected, settlements, cards] = await Promise.all([
    db
      .from('invoices')
      .select('total_cents')
      .eq('company_id', company.id)
      .neq('status', 'draft')
      .is('voided_at', null)
      .gte('issued_on', periodStart)
      .lte('issued_on', periodEnd),
    db
      .from('payments')
      .select('amount_cents')
      .eq('company_id', company.id)
      .is('voided_at', null)
      .gte('received_on', periodStart)
      .lte('received_on', periodEnd),
    db
      .from('settlements')
      .select('net_cents, driver_id')
      .eq('company_id', company.id)
      .in('status', ['approved', 'paid'])
      .eq('period_end', periodEnd),
    db
      .from('suggestions')
      .select('type, title, detail')
      .eq('company_id', company.id)
      .eq('status', 'open')
      .order('created_at', { ascending: true })
      .limit(50),
  ]);

  for (const [what, result] of [
    ['invoices', invoiced],
    ['payments', collected],
    ['settlements', settlements],
    ['suggestions', cards],
  ] as const) {
    if (result.error) throw new Error(`${what}: ${result.error.message}`);
  }

  const open: Card[] = (cards.data ?? []).map((row) => ({
    type: row.type,
    title: row.title,
    detail: row.detail,
  }));

  return {
    addresses,
    facts: {
      companyName: company.name,
      periodStart,
      periodEnd,
      delivered: week.byLoad.length,
      miles: week.total.miles,
      revenueCents: week.total.revenueCents,
      costCents: week.total.driverCents + week.total.fuelCents + week.total.otherCents,
      invoicedCents: (invoiced.data ?? []).reduce((total, row) => total + row.total_cents, 0),
      collectedCents: (collected.data ?? []).reduce((total, row) => total + row.amount_cents, 0),
      owedCents: owedOf(week.owed),
      overdueCents: overdueOf(week.owed),
      driverPayCents: (settlements.data ?? []).reduce((total, row) => total + row.net_cents, 0),
      driversPaid: new Set((settlements.data ?? []).map((row) => row.driver_id)).size,
      openCards: open.length,
      top: mostImportant(open),
      appUrl: APP_URL(),
    },
  };
}

export const sendWeeklyDigest: Task = async (_payload, helpers) => {
  const db = serviceDb();
  const sender = emailSender();

  const { data: companies, error } = await everyRow((from, to) =>
    db
      .from('companies')
      .select('id, name, timezone, week_ends_on, weekly_digest, weekly_digest_sent_for')
      .is('archived_at', null)
      .eq('weekly_digest', true)
      .order('id', { ascending: true })
      .range(from, to),
  );

  if (error) throw new Error(`companies: ${error.message}`);
  if (!companies || companies.length === 0) return;

  let sent = 0;

  for (const company of companies) {
    // Monday morning where they are, not where the server is.
    if (
      weekdayInZone(company.timezone) !== DIGEST_WEEKDAY
      || hourInZone(company.timezone) < DIGEST_HOUR
    ) {
      continue;
    }

    const today = todayInZone(company.timezone);
    const { periodEnd } = lastClosedWeek(today, company.week_ends_on);

    // Already covered: a restart on a Monday must not send it twice.
    if (company.weekly_digest_sent_for !== null && company.weekly_digest_sent_for >= periodEnd) {
      continue;
    }

    const gathered = await digestFor(
      { id: company.id, name: company.name, weekEndsOn: company.week_ends_on },
      today,
    );
    if (gathered === null) continue;

    const letter = buildDigest(gathered.facts);

    for (const to of gathered.addresses) {
      const result = await sender.send({
        to,
        subject: letter.subject,
        body: letter.body,
        attachments: [],
      });

      if (!result.ok) {
        helpers.logger.error(`weekly digest: ${company.name} — ${result.because}`);
      }
    }

    // Recorded whichever sender answered: the mark means the week has been
    // dealt with, not that an email left the building. A week that failed to
    // send is not worth sending on Tuesday — by then it is the wrong letter.
    await db
      .from('companies')
      .update({ weekly_digest_sent_for: periodEnd })
      .eq('id', company.id);

    sent += 1;
  }

  if (sent > 0) {
    helpers.logger.info(`weekly digest: sent for ${sent} compan${sent === 1 ? 'y' : 'ies'}`);
  }
};
