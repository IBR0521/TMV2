import { describe, expect, it } from 'vitest';
import {
  buildIftaQuarter,
  DEFAULT_FLEET_MPG,
  previousQuarter,
  quarterIsOver,
  quarterLabel,
  quarterOf,
  quarterRange, returnLeftOut } from '@/domain/ifta';

/**
 * A quarter's IFTA return, worked out by hand first.
 *
 * docs/build-plan.md, phase 7 "done when": "An IFTA quarter built from a
 * fixture matches a hand calculation, including a state with a credit."
 *
 * The fixture: a truck that ran 24,000 miles in the quarter and bought 4,000
 * gallons, so the fleet does 6 miles a gallon exactly — chosen so every
 * figure below can be checked on paper.
 *
 *   TN  8,400 miles -> 1,400 gal burned; 2,000 bought at 0.2700
 *   GA  6,600 miles -> 1,100 gal burned;   900 bought at 0.3260
 *   TX  5,400 miles ->   900 gal burned;   700 bought at 0.2000
 *   AL  3,600 miles ->   600 gal burned;   400 bought at 0.2900
 *                      ------            -----
 *                       4,000             4,000
 */
const MILES = [
  { state: 'TN', miles: 8_400 },
  { state: 'GA', miles: 6_600 },
  { state: 'TX', miles: 5_400 },
  { state: 'AL', miles: 3_600 },
];

const FUEL = [
  { state: 'TN', gallons: 2_000, amountCents: 720_000 },
  { state: 'GA', gallons: 900, amountCents: 330_000 },
  { state: 'TX', gallons: 700, amountCents: 245_000 },
  { state: 'AL', gallons: 400, amountCents: 148_000 },
];

const RATES = [
  { state: 'TN', rate: 0.27 },
  { state: 'GA', rate: 0.326 },
  { state: 'TX', rate: 0.2 },
  { state: 'AL', rate: 0.29 },
];

const quarter = buildIftaQuarter({ milesByState: MILES, fuelByState: FUEL, rates: RATES });
const lineFor = (state: string) => quarter.lines.find((line) => line.state === state);

describe('the fleet’s miles per gallon', () => {
  it('is every mile over every gallon, not a figure from settings', () => {
    expect(quarter.totalMiles).toBe(24_000);
    expect(quarter.totalGallons).toBe(4_000);
    expect(quarter.fleetMpg).toBe(6);
    expect(quarter.mpgEstimated).toBe(false);
  });

  it('falls back only when there is no fuel to divide by', () => {
    const noFuel = buildIftaQuarter({ milesByState: MILES, fuelByState: [], rates: RATES });

    expect(noFuel.fleetMpg).toBe(DEFAULT_FLEET_MPG);
    expect(noFuel.mpgEstimated).toBe(true);
  });
});

describe('what each jurisdiction is owed', () => {
  /** TN: burned 1,400, bought 2,000 — 600 gallons of credit at 27¢ = -$162.00. */
  it('is a credit where more was bought than burned', () => {
    const tn = lineFor('TN');

    expect(tn?.taxableGallons).toBe(1_400);
    expect(tn?.purchasedGallons).toBe(2_000);
    expect(tn?.taxCents).toBe(-16_200);
  });

  /** GA: burned 1,100, bought 900 — 200 gallons owed at 32.6¢ = $65.20. */
  it('is tax where more was burned than bought', () => {
    const ga = lineFor('GA');

    expect(ga?.taxableGallons).toBe(1_100);
    expect(ga?.taxCents).toBe(6_520);
  });

  /** TX: 200 gallons at 20¢ = $40.00. AL: 200 at 29¢ = $58.00. */
  it('comes to the same by hand, jurisdiction by jurisdiction', () => {
    expect(lineFor('TX')?.taxCents).toBe(4_000);
    expect(lineFor('AL')?.taxCents).toBe(5_800);
  });

  /** -162.00 + 65.20 + 40.00 + 58.00 = $1.20 owed in all. */
  it('nets to what the carrier actually sends', () => {
    expect(quarter.netTaxCents).toBe(120);
  });

  it('lists the jurisdictions in the order a return does', () => {
    expect(quarter.lines.map((line) => line.state)).toEqual(['AL', 'GA', 'TN', 'TX']);
  });
});

describe('a jurisdiction with no published rate', () => {
  const short = buildIftaQuarter({
    milesByState: [...MILES, { state: 'NM', miles: 1_200 }],
    fuelByState: FUEL,
    rates: RATES,
  });

  /**
   * v1 fell back to an invented 25¢ a gallon here. A return filed on a
   * made-up rate is worse than one that is late, so this says what is
   * missing and works out nothing for it.
   */
  it('is reported rather than guessed at', () => {
    const nm = short.lines.find((line) => line.state === 'NM');

    expect(nm?.rate).toBeNull();
    expect(nm?.rateMissing).toBe(true);
    expect(nm?.taxCents).toBe(0);
    expect(short.missingRates).toEqual(['NM']);
  });

  it('still counts its miles towards the fleet’s MPG', () => {
    expect(short.totalMiles).toBe(25_200);
    expect(short.fleetMpg).toBe(6.3);
  });
});

describe('fuel bought where nothing was driven', () => {
  it('is still a credit, and still on the return', () => {
    const detour = buildIftaQuarter({
      milesByState: MILES,
      fuelByState: [...FUEL, { state: 'MS', gallons: 100, amountCents: 36_000 }],
      rates: [...RATES, { state: 'MS', rate: 0.184 }],
    });

    const ms = detour.lines.find((line) => line.state === 'MS');

    expect(ms?.miles).toBe(0);
    expect(ms?.taxableGallons).toBe(0);
    expect(ms?.taxCents).toBe(-1_840);
    expect(ms?.rateMissing).toBe(false);
  });
});

describe('a quarter with nothing in it', () => {
  it('comes to nothing, and says the MPG is a stand-in', () => {
    const empty = buildIftaQuarter({ milesByState: [], fuelByState: [], rates: RATES });

    expect(empty.lines).toEqual([]);
    expect(empty.netTaxCents).toBe(0);
    expect(empty.mpgEstimated).toBe(true);
  });
});

describe('which quarter a day is in', () => {
  it('is the one a carrier would say', () => {
    expect(quarterOf('2026-01-01')).toEqual({ year: 2026, quarter: 1 });
    expect(quarterOf('2026-06-30')).toEqual({ year: 2026, quarter: 2 });
    expect(quarterOf('2026-09-15')).toEqual({ year: 2026, quarter: 3 });
    expect(quarterOf('2026-12-31')).toEqual({ year: 2026, quarter: 4 });
  });

  it('knows the one before it, over a new year', () => {
    expect(previousQuarter('2026-11-30')).toEqual({ year: 2026, quarter: 3 });
    expect(previousQuarter('2026-01-04')).toEqual({ year: 2025, quarter: 4 });
  });

  it('runs from the first day to the last, February included', () => {
    expect(quarterRange({ year: 2026, quarter: 1 })).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
    });
    expect(quarterRange({ year: 2026, quarter: 4 })).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
    // 2028 is a leap year; the range still ends on the 31st of March.
    expect(quarterRange({ year: 2028, quarter: 1 }).to).toBe('2028-03-31');
  });

  it('is filed only once it has ended', () => {
    expect(quarterIsOver({ year: 2026, quarter: 3 }, '2026-11-30')).toBe(true);
    expect(quarterIsOver({ year: 2026, quarter: 4 }, '2026-11-30')).toBe(false);
    expect(quarterIsOver({ year: 2026, quarter: 4 }, '2027-01-01')).toBe(true);
  });

  it('reads as a carrier says it', () => {
    expect(quarterLabel({ year: 2026, quarter: 3 })).toBe('Q3 2026');
  });
});

describe('a return that is not finished', () => {
  it('says what it leaves out, so a credit does not read as the answer', () => {
    expect(returnLeftOut(['NM', 'OR', 'KY', 'NY'], 0)).toBe('Not complete: no tax rate for NM, OR, KY, NY');
    expect(returnLeftOut([], 1)).toBe('Not complete: 1 load with no miles by state');
    expect(returnLeftOut(['OR'], 3)).toBe(
      'Not complete: no tax rate for OR and 3 loads with no miles by state',
    );
  });

  it('says nothing when it has everything', () => {
    expect(returnLeftOut([], 0)).toBeNull();
  });
});

