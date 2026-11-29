/**
 * How fast a broker actually pays.
 *
 * Pure: no database, no network, no clock. Everything is worked out from the
 * invoices themselves, because a column saying "pays slowly" would be somebody
 * else's opinion from a year ago.
 *
 * docs/build-plan.md, phase 5 step 7: "flag brokers who pay slowly on the
 * customer page". docs/spec/spec.md, module 8: "R: broker scorecard (pay
 * speed, detention history)."
 *
 * What a carrier wants from this is one sentence at booking time: is this
 * broker going to sit on my money. So it answers in days — what they take,
 * against what they agreed — and says plainly when there is not enough history
 * to say anything, which for a small fleet is most new customers.
 */
export type SettledInvoice = {
  /** The day it was issued. */
  issuedOn: string;
  /** The day the money that cleared it arrived, or null if it has not. */
  paidOn: string | null;
  dueOn: string;
  /** What is still owed on it, in cents. */
  owedCents: number;
};

export type PayRecord = {
  /** How many paid invoices this is worked out from. */
  paidCount: number;
  /** Average days from issuing to the money arriving, or null with none. */
  averageDays: number | null;
  /** The slowest one of them, in days. */
  slowestDays: number | null;
  /** Invoices past their due date with money still on them, and what is on them. */
  overdueCount: number;
  overdueCents: number;
  /** How they pay, in one word. */
  verdict: 'no history' | 'on time' | 'a little late' | 'slow';
  /** The sentence to put on the screen. */
  words: string;
};

const DAY = 86_400_000;

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / DAY);
}

/**
 * `termsDays` is what this customer agreed to, so "slow" means slow against
 * their own terms rather than against a number TruckMates made up: a broker on
 * net 45 who pays on day 44 is not late, and one on net 15 who takes 30 is.
 */
export function payRecord(
  invoices: readonly SettledInvoice[],
  today: string,
  termsDays: number,
): PayRecord {
  const paid = invoices.filter(
    (invoice): invoice is SettledInvoice & { paidOn: string } =>
      invoice.paidOn !== null && invoice.owedCents <= 0,
  );

  const taken = paid.map((invoice) => daysBetween(invoice.issuedOn, invoice.paidOn));

  const overdue = invoices.filter(
    (invoice) => invoice.owedCents > 0 && daysBetween(invoice.dueOn, today) > 0,
  );

  const overdueCents = overdue.reduce((total, invoice) => total + invoice.owedCents, 0);

  const averageDays =
    taken.length === 0
      ? null
      : Math.round(taken.reduce((total, days) => total + days, 0) / taken.length);

  const slowestDays = taken.length === 0 ? null : Math.max(...taken);

  // Three paid invoices is the least that says anything. Below that it is one
  // broker's accounts payable having a slow week, and a carrier should not be
  // choosing loads on it.
  if (averageDays === null || paid.length < 3) {
    return {
      paidCount: paid.length,
      averageDays,
      slowestDays,
      overdueCount: overdue.length,
      overdueCents,
      verdict: 'no history',
      words:
        paid.length === 0
          ? 'They have not paid an invoice yet.'
          : `Only ${paid.length} paid ${paid.length === 1 ? 'invoice' : 'invoices'} so far — too few to say.`,
    };
  }

  // A week over the agreed terms is the line. Freight is paid by post and by
  // batch runs, so a day or two either side of net 30 is how the whole
  // industry works and flagging it would make the flag worthless.
  const over = averageDays - termsDays;
  const verdict = over > 7 ? 'slow' : over > 2 ? 'a little late' : 'on time';

  const words =
    verdict === 'on time'
      ? `Pays in ${averageDays} days, on terms of ${termsDays}.`
      : `Takes ${averageDays} days on terms of ${termsDays} — ${over} over.`;

  return { paidCount: paid.length, averageDays, slowestDays, overdueCount: overdue.length, overdueCents, verdict, words };
}

/** The short form for a table cell. */
export function paySpeedLabel(record: PayRecord): string {
  if (record.averageDays === null || record.verdict === 'no history') return '—';
  return `${record.averageDays} days`;
}
