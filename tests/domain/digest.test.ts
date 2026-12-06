import { describe, expect, it } from 'vitest';
import { buildDigest, mostImportant, type Card, type WeekFacts } from '@/domain/digest';

/**
 * The Monday letter (docs/build-plan.md, phase 8 item 7).
 *
 * Checked as words, because that is what an owner receives. The figures are
 * gathered by worker/tasks/send-weekly-digest.ts from the same Reports
 * service the screen uses; what is tested here is that nothing is invented
 * between the figures and the sentence.
 */
const FACTS: WeekFacts = {
  companyName: 'Redline Carriers',
  periodStart: '2026-11-23',
  periodEnd: '2026-11-29',
  delivered: 7,
  miles: 6_420,
  revenueCents: 1_842_000,
  costCents: 1_118_000,
  invoicedCents: 1_650_000,
  collectedCents: 980_000,
  owedCents: 4_312_000,
  overdueCents: 1_343_200,
  driverPayCents: 712_500,
  driversPaid: 6,
  openCards: 9,
  top: [
    { type: 'invoice.overdue', title: 'Invoice 1042 is 21 days past due', detail: '$2,880' },
    { type: 'compliance.expiring', title: 'Dee Baker: medical card — 6 days left', detail: null },
    { type: 'maintenance.due', title: 'Unit 122: oil change — overdue by 1,400 miles', detail: null },
  ],
  appUrl: 'https://app.truckmates.test',
};

describe('what gets to the top', () => {
  const cards: Card[] = [
    { type: 'load.delivered', title: 'Invoice 1063 is ready', detail: null },
    { type: 'maintenance.due', title: 'Unit 122: oil change', detail: null },
    { type: 'invoice.overdue', title: 'Invoice 1042 is 21 days past due', detail: null },
    { type: 'compliance.expiring', title: 'Dee Baker: medical card', detail: null },
    { type: 'something.new', title: 'Something nobody has ranked', detail: null },
  ];

  it('puts money that has stopped moving first', () => {
    expect(mostImportant(cards).map((card) => card.type)).toEqual([
      'invoice.overdue',
      'compliance.expiring',
      'maintenance.due',
    ]);
  });

  it('keeps an unranked card rather than dropping it', () => {
    expect(mostImportant(cards, 5).map((card) => card.type)).toContain('something.new');
    expect(mostImportant(cards, 5)).toHaveLength(5);
  });

  it('asks for three and gets three, or fewer when there are fewer', () => {
    expect(mostImportant(cards.slice(0, 2))).toHaveLength(2);
    expect(mostImportant([])).toEqual([]);
  });
});

describe('the letter', () => {
  const letter = buildDigest(FACTS);

  it('says the week in the subject, so it reads on a lock screen', () => {
    expect(letter.subject).toBe('Redline Carriers: 7 delivered, $7,240 profit');
  });

  it('rounds to whole dollars, because nobody reads cents on a Monday', () => {
    expect(letter.body).toContain('Revenue          $18,420');
    expect(letter.body).toContain('Cost             $11,180');
    expect(letter.body).toContain('Profit           $7,240');
  });

  it('works the per-mile figures out from the same numbers', () => {
    // 1,842,000 cents over 6,420 miles = $2.87 a mile.
    expect(letter.body).toContain('($2.87 a mile)');
    expect(letter.body).toContain('($1.13 a mile)');
  });

  it('says what is owed and how much of it is late', () => {
    expect(letter.body).toContain('Still owed       $43,120, of which $13,432 is past due');
  });

  it('names the three cards and counts the rest', () => {
    expect(letter.body).toContain('- Invoice 1042 is 21 days past due');
    expect(letter.body).toContain('and 6 more on Today.');
  });

  it('ends with one link and the way to stop it', () => {
    expect(letter.body).toContain('https://app.truckmates.test/today');
    expect(letter.body).toContain('Turn it off in Settings → Company.');
  });

  it('is plain text, because it is read on a phone at six in the morning', () => {
    expect(letter.body).not.toContain('<');
  });
});

describe('a quiet week', () => {
  const quiet = buildDigest({
    ...FACTS,
    delivered: 0,
    miles: 0,
    revenueCents: 0,
    costCents: 0,
    invoicedCents: 0,
    collectedCents: 0,
    driverPayCents: 0,
    driversPaid: 0,
    openCards: 0,
    top: [],
  });

  it('says nothing was delivered rather than printing zeroes', () => {
    expect(quiet.body).toContain('Nothing delivered.');
    expect(quiet.body).not.toContain('a mile');
  });

  it('still says what is owed, because that does not go away', () => {
    expect(quiet.body).toContain('Still owed       $43,120');
  });

  it('says so when there is nothing waiting', () => {
    expect(quiet.body).toContain('Nothing waiting. Have a good week.');
    expect(quiet.subject).toBe('Redline Carriers: last week, and 0 waiting');
  });

  it('does not pretend a driver was paid', () => {
    expect(quiet.body).toContain('Driver pay       nothing approved');
  });
});

describe('a week that lost money', () => {
  it('says so with a minus, rather than hiding it', () => {
    const bad = buildDigest({ ...FACTS, revenueCents: 400_000, costCents: 650_000 });

    expect(bad.body).toContain('Profit           -$2,500');
    expect(bad.subject).toContain('-$2,500 profit');
  });
});
