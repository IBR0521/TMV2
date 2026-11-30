import { describe, expect, it } from 'vitest';
import { csv, group, line, NOTHING, plus } from '@/domain/reports';

/**
 * The arithmetic behind the reports. Every figure below was worked out on
 * paper first.
 */
const money = {
  revenueCents: 250_000,
  driverCents: 60_000,
  fuelCents: 41_200,
  otherCents: 8_800,
};

describe('one load', () => {
  const only = line(money, 1_000);

  it('is what came in less what went out', () => {
    // $2,500 − ($600 + $412 + $88) = $1,400.
    expect(only.profitCents).toBe(140_000);
  });

  it('is divided by the miles that earned it', () => {
    expect(only.revenuePerMileCents).toBe(250);
    expect(only.costPerMileCents).toBe(110);
    expect(only.profitPerMileCents).toBe(140);
  });

  it('says nothing a mile when there are no miles', () => {
    const noMiles = line(money, 0);

    expect(noMiles.profitCents).toBe(140_000);
    expect(noMiles.revenuePerMileCents).toBeNull();
    expect(noMiles.costPerMileCents).toBeNull();
  });
});

describe('a group of loads', () => {
  /**
   * Two loads: 1,000 miles making $1,400 and 200 miles making $400. Together
   * they make $1,800 over 1,200 miles — $1.50 a mile.
   *
   * Averaging the two per-mile figures instead would say $2.70, which is the
   * number a short expensive run flatters a carrier with.
   */
  const rows = [
    { key: 'a' as const, money, miles: 1_000 },
    {
      key: 'a' as const,
      money: { revenueCents: 60_000, driverCents: 12_000, fuelCents: 6_000, otherCents: 2_000 },
      miles: 200,
    },
  ];

  it('divides the total by the total, not the average of the averages', () => {
    const totals = group(rows).get('a');

    expect(totals?.profitCents).toBe(180_000);
    expect(totals?.miles).toBe(1_200);
    expect(totals?.profitPerMileCents).toBe(150);
  });

  it('keeps each group to itself', () => {
    const two = group([...rows, { key: 'b' as const, money, miles: 500 }]);

    expect(two.get('a')?.miles).toBe(1_200);
    expect(two.get('b')?.miles).toBe(500);
  });
});

describe('adding money up', () => {
  it('adds every part, and nothing adds nothing', () => {
    expect(plus(money, NOTHING)).toEqual(money);
    expect(plus(money, money).revenueCents).toBe(500_000);
  });
});

describe('the CSV behind a report', () => {
  it('quotes every field, so a comma in a name cannot shift a column', () => {
    const out = csv(['Driver', 'Profit'], [['Hill, Marcus', '1400.00']]);

    expect(out).toBe('"Driver","Profit"\n"Hill, Marcus","1400.00"\n');
  });

  it('escapes a quote by doubling it, as a spreadsheet expects', () => {
    expect(csv(['Name'], [['The "Big" Rig']])).toContain('"The ""Big"" Rig"');
  });

  it('ends with a newline, which some tools need to see the last row', () => {
    expect(csv(['A'], [['b']]).endsWith('\n')).toBe(true);
  });
});
