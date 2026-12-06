/**
 * The Monday letter to the owner.
 *
 * Pure: no database, no network, no clock. The gathering is in
 * worker/tasks/send-weekly-digest.ts; the words are here, where they can be
 * read in a test instead of in somebody's inbox.
 *
 * docs/spec/spec.md: "The weekly owner digest email is not an event; it is a
 * template filled from the reports every Monday (no AI)." Plain text, short,
 * and nothing in it that is not a figure from the week that just ended: an
 * owner who finds one invented sentence stops opening the next one.
 */
import { periodWords } from './pay';

export type Card = {
  type: string;
  title: string;
  detail: string | null;
};

export type WeekFacts = {
  companyName: string;
  /** The week that just closed, on the carrier's own week-ending day. */
  periodStart: string;
  periodEnd: string;

  delivered: number;
  miles: number;
  revenueCents: number;
  costCents: number;

  invoicedCents: number;
  collectedCents: number;
  /** Everything still out, and the part of it that is past due. */
  owedCents: number;
  overdueCents: number;

  driverPayCents: number;
  driversPaid: number;

  openCards: number;
  /** The three worth opening the app for, worst first. */
  top: readonly Card[];

  /** Where the app lives, for the one link at the bottom. */
  appUrl: string;
};

/**
 * Which kinds of card are worth an owner's Monday.
 *
 * Money that has stopped moving first, then paperwork that will stop a truck,
 * then everything else. A card not on this list is not unimportant — it is
 * just not more important than these.
 */
const IMPORTANCE: Record<string, number> = {
  'invoice.overdue': 0,
  'settlement.questioned': 1,
  'compliance.expiring': 2,
  'maintenance.due': 3,
  'load.delivered': 4,
  'week.closed': 5,
  'quarter.closed': 6,
  'driver.fact.refused': 7,
};

const LAST = 99;

/** Worst first, and a stable order for cards of the same kind. */
export function mostImportant(cards: readonly Card[], howMany = 3): Card[] {
  return [...cards]
    .sort((a, b) => (IMPORTANCE[a.type] ?? LAST) - (IMPORTANCE[b.type] ?? LAST))
    .slice(0, howMany);
}

function dollars(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  return `${sign}$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`;
}

function perMile(cents: number, miles: number): string {
  return miles === 0 ? '—' : `$${(cents / miles / 100).toFixed(2)}`;
}

export type Letter = { subject: string; body: string };

/**
 * The letter itself.
 *
 * One screen of plain text: what the week did, what is owed, what is waiting.
 * No HTML, because an owner reads this on a phone at six in the morning and
 * a layout that needs images loaded is a layout they do not read.
 */
export function buildDigest(facts: WeekFacts): Letter {
  const profitCents = facts.revenueCents - facts.costCents;
  const week = periodWords(facts.periodStart, facts.periodEnd);

  const lines: string[] = [
    `${facts.companyName} — week of ${week}`,
    '',
    'THE WEEK',
    facts.delivered === 0
      ? '  Nothing delivered.'
      : `  Delivered        ${facts.delivered} ${facts.delivered === 1 ? 'load' : 'loads'}, ${facts.miles.toLocaleString('en-US')} miles`,
  ];

  if (facts.delivered > 0) {
    lines.push(
      `  Revenue          ${dollars(facts.revenueCents)}  (${perMile(facts.revenueCents, facts.miles)} a mile)`,
      `  Cost             ${dollars(facts.costCents)}  (${perMile(facts.costCents, facts.miles)} a mile)`,
      `  Profit           ${dollars(profitCents)}  (${perMile(profitCents, facts.miles)} a mile)`,
    );
  }

  lines.push(
    '',
    'THE MONEY',
    `  Invoiced         ${dollars(facts.invoicedCents)}`,
    `  Collected        ${dollars(facts.collectedCents)}`,
    `  Still owed       ${dollars(facts.owedCents)}`
      + (facts.overdueCents === 0 ? '' : `, of which ${dollars(facts.overdueCents)} is past due`),
    facts.driversPaid === 0
      ? '  Driver pay       nothing approved'
      : `  Driver pay       ${dollars(facts.driverPayCents)} to ${facts.driversPaid} ${facts.driversPaid === 1 ? 'driver' : 'drivers'}`,
  );

  lines.push('', 'NEEDS YOU');

  if (facts.top.length === 0) {
    lines.push('  Nothing waiting. Have a good week.');
  } else {
    for (const card of facts.top) {
      lines.push(`  - ${card.title}`);
      if (card.detail !== null && card.detail.trim() !== '') {
        lines.push(`    ${card.detail.trim()}`);
      }
    }

    const rest = facts.openCards - facts.top.length;
    if (rest > 0) {
      lines.push(`  and ${rest} more on Today.`);
    }
  }

  lines.push(
    '',
    `${facts.appUrl}/today`,
    '',
    'This is the Monday digest. Turn it off in Settings → Company.',
  );

  return {
    subject:
      facts.delivered === 0
        ? `${facts.companyName}: last week, and ${facts.openCards} waiting`
        : `${facts.companyName}: ${facts.delivered} delivered, ${dollars(profitCents)} profit`,
    body: `${lines.join('\n')}\n`,
  };
}
