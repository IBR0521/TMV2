import { describe, expect, it } from 'vitest';
import {
  buildDraft,
  deductionApplies,
  earningForLoad,
  hourlyEarning,
  lastClosedWeek,
  periodWords,
  profileOn,
  totals,
  weekContaining,
  type Advance,
  type Deduction,
  type PaidLoad,
  type PayProfile,
} from '@/domain/pay';

/**
 * A week's pay, worked out by hand first and then asserted.
 *
 * docs/build-plan.md, phase 6 "done when": "Fixture weeks for all four pay
 * types match hand calculations to the cent." Every figure below was added up
 * on paper before it was typed, which is the only way this file is worth
 * anything.
 */
const PERIOD = { periodStart: '2026-11-23', periodEnd: '2026-11-29' };

const profile = (over: Partial<PayProfile> = {}): PayProfile => ({
  id: 'p1',
  basis: 'per_mile',
  rateCents: 60,
  percentBp: 0,
  minimumCents: null,
  effectiveFrom: '2026-01-01',
  effectiveTo: null,
  ...over,
});

const load = (over: Partial<PaidLoad> = {}): PaidLoad => ({
  loadId: 'l1',
  loadNumber: '1041',
  deliveredOn: '2026-11-25',
  loadedMiles: 500,
  emptyMiles: 0,
  linehaulCents: 250_000,
  otherBilledCents: 0,
  reimbursedCents: 0,
  hasPod: true,
  ...over,
});

const draft = (over: Partial<Parameters<typeof buildDraft>[0]> = {}) =>
  buildDraft({
    ...PERIOD,
    loads: [load()],
    profiles: [profile()],
    deductions: [],
    advances: [],
    carriedInCents: 0,
    percentBase: 'all_billed',
    ...over,
  });

// ---------------------------------------------------------------------------
// The four bases
// ---------------------------------------------------------------------------
describe('a per-mile week', () => {
  /**
   * Three loads at 60¢ a mile:
   *   1041: 500 loaded + 120 empty = 620 miles -> $372.00
   *   1042: 300 loaded +  40 empty = 340 miles -> $204.00
   *   1043: 800 loaded +   0 empty = 800 miles -> $480.00
   * Gross $1,056.00
   */
  const week = draft({
    loads: [
      load({ loadId: 'a', loadNumber: '1041', loadedMiles: 500, emptyMiles: 120 }),
      load({ loadId: 'b', loadNumber: '1042', loadedMiles: 300, emptyMiles: 40 }),
      load({ loadId: 'c', loadNumber: '1043', loadedMiles: 800, emptyMiles: 0 }),
    ],
  });

  it('pays every mile driven, loaded and empty', () => {
    expect(week.grossCents).toBe(105_600);
    expect(week.netCents).toBe(105_600);
    expect(week.lines).toHaveLength(3);
  });

  it('says on each line how it was worked out', () => {
    expect(week.lines[0]?.description).toBe('Load #1041 — 620 miles at $0.60');
  });

  it('flags a load with no miles rather than quietly paying nothing', () => {
    const missing = draft({
      loads: [load({ loadedMiles: 0, emptyMiles: 0 })],
    });

    expect(missing.grossCents).toBe(0);
    expect(missing.exceptions.map((problem) => problem.kind)).toContain('no_miles');
    expect(missing.exceptions[0]?.words).toContain('Enter the miles');
  });
});

describe('a percentage week', () => {
  /**
   * An owner-operator on 28% of everything billed:
   *   1041: $2,500 linehaul + $192 fuel = $2,692.00 -> $753.76
   *   1042: $1,800 linehaul + $140 fuel = $1,940.00 -> $543.20
   * Gross $1,296.96
   */
  const loads = [
    load({
      loadId: 'a',
      loadNumber: '1041',
      linehaulCents: 250_000,
      otherBilledCents: 19_200,
    }),
    load({
      loadId: 'b',
      loadNumber: '1042',
      linehaulCents: 180_000,
      otherBilledCents: 14_000,
    }),
  ];

  const percent = profile({ basis: 'percent', rateCents: 0, percentBp: 2_800 });

  it('takes it off everything billed', () => {
    const week = draft({ loads, profiles: [percent] });

    expect(week.lines[0]?.amountCents).toBe(75_376);
    expect(week.lines[1]?.amountCents).toBe(54_320);
    expect(week.grossCents).toBe(129_696);
  });

  it('takes it off the linehaul alone when that is the deal', () => {
    // 28% of $2,500 and of $1,800: $700.00 and $504.00.
    const week = draft({ loads, profiles: [percent], percentBase: 'linehaul_only' });

    expect(week.lines[0]?.amountCents).toBe(70_000);
    expect(week.lines[1]?.amountCents).toBe(50_400);
    expect(week.grossCents).toBe(120_400);
  });

  /**
   * v1's bug: it took the percentage of the whole load value with the lumper
   * in it, then reimbursed the lumper as well. $125 paid at the dock came
   * back as $125 plus 28% of $125 — the driver was paid for it twice.
   */
  it('never pays a percentage of money the driver is being paid back', () => {
    const week = draft({
      loads: [
        load({
          linehaulCents: 250_000,
          otherBilledCents: 0,
          reimbursedCents: 12_500,
        }),
      ],
      profiles: [percent],
    });

    const earning = week.lines.find((line) => line.kind === 'earning');
    const reimbursement = week.lines.find((line) => line.kind === 'reimbursement');

    // 28% of the $2,500 linehaul, and the $125 back in full. Not a cent more.
    expect(earning?.amountCents).toBe(70_000);
    expect(reimbursement?.amountCents).toBe(12_500);
    expect(week.grossCents).toBe(82_500);
  });
});

describe('a flat-rate week', () => {
  /** $350 a load, four loads: $1,400.00, whatever the miles were. */
  it('pays the same for every load', () => {
    const week = draft({
      loads: ['1041', '1042', '1043', '1044'].map((number, index) =>
        load({ loadId: `l${index}`, loadNumber: number, loadedMiles: 100 * (index + 1) }),
      ),
      profiles: [profile({ basis: 'flat', rateCents: 35_000 })],
    });

    expect(week.grossCents).toBe(140_000);
    expect(week.lines.every((line) => line.amountCents === 35_000)).toBe(true);
  });
});

describe('an hourly week', () => {
  /** 46.5 hours at $24.00: $1,116.00. */
  it('pays the hours the office entered, not the loads', () => {
    const week = draft({
      loads: [load(), load({ loadId: 'b', loadNumber: '1042' })],
      profiles: [profile({ basis: 'hourly', rateCents: 2_400 })],
      hoursWorked: 46.5,
    });

    expect(week.grossCents).toBe(111_600);
    expect(week.lines).toHaveLength(1);
    expect(week.lines[0]?.description).toBe('46.5 hours at $24.00');
  });

  it('still pays back what the driver spent at a dock', () => {
    const week = draft({
      loads: [load({ reimbursedCents: 12_500 })],
      profiles: [profile({ basis: 'hourly', rateCents: 2_400 })],
      hoursWorked: 40,
    });

    expect(week.grossCents).toBe(96_000 + 12_500);
  });

  it('is nothing at all when nobody entered the hours', () => {
    const week = draft({ profiles: [profile({ basis: 'hourly', rateCents: 2_400 })] });

    expect(week.grossCents).toBe(0);
    expect(week.lines).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// What comes off
// ---------------------------------------------------------------------------
describe('what comes off the week', () => {
  const deduction = (over: Partial<Deduction> = {}): Deduction => ({
    id: 'd1',
    kind: 'insurance',
    description: 'Occupational accident',
    amountCents: 4_500,
    frequency: 'weekly',
    startsOn: '2026-01-01',
    endsOn: null,
    ...over,
  });

  const advance: Advance = {
    id: 'a1',
    paidOn: '2026-11-26',
    amountCents: 30_000,
    note: 'Fuel in Amarillo',
  };

  /**
   * 620 miles at 60¢ = $372.00, less $45.00 insurance and a $300.00 advance:
   * net $27.00.
   */
  it('takes deductions and advances off, and nets what is left', () => {
    const week = draft({
      loads: [load({ loadedMiles: 500, emptyMiles: 120 })],
      deductions: [deduction()],
      advances: [advance],
    });

    expect(week.grossCents).toBe(37_200);
    expect(week.deductionsCents).toBe(34_500);
    expect(week.netCents).toBe(2_700);
  });

  it('writes a deduction as a negative line, so the statement adds up', () => {
    const week = draft({ deductions: [deduction()] });
    const line = week.lines.find((entry) => entry.kind === 'deduction');

    expect(line?.amountCents).toBe(-4_500);
    expect(week.lines.reduce((total, entry) => total + entry.amountCents, 0)).toBe(
      week.grossCents - week.deductionsCents,
    );
  });

  it('leaves an advance paid after the period for next week', () => {
    const week = draft({
      advances: [{ ...advance, paidOn: '2026-12-02' }],
    });

    expect(week.lines.some((line) => line.kind === 'advance')).toBe(false);
  });

  describe('a monthly deduction', () => {
    const lease = deduction({ kind: 'lease', description: 'Truck lease', frequency: 'monthly', amountCents: 160_000 });

    it('comes off the week that contains the first of the month', () => {
      expect(deductionApplies(lease, '2026-11-30', '2026-12-06')).toBe(true);
    });

    it('does not come off any other week of it', () => {
      expect(deductionApplies(lease, '2026-11-23', '2026-11-29')).toBe(false);
      expect(deductionApplies(lease, '2026-12-07', '2026-12-13')).toBe(false);
    });

    it('stops when it has ended', () => {
      expect(
        deductionApplies({ ...lease, endsOn: '2026-11-15' }, '2026-11-30', '2026-12-06'),
      ).toBe(false);
    });
  });
});

describe('a week that ends short', () => {
  /**
   * An owner-operator: one load at 28% of $1,000 is $280.00, against a
   * $1,600.00 lease. $1,320.00 short, nothing paid, and it follows them.
   */
  const week = draft({
    loads: [load({ linehaulCents: 100_000 })],
    profiles: [profile({ basis: 'percent', rateCents: 0, percentBp: 2_800 })],
    deductions: [
      {
        id: 'd1',
        kind: 'lease',
        description: 'Truck lease',
        amountCents: 160_000,
        frequency: 'weekly',
        startsOn: '2026-01-01',
        endsOn: null,
      },
    ],
  });

  it('pays nothing rather than a negative amount', () => {
    expect(week.netCents).toBe(0);
  });

  it('carries the shortfall to next week and says so', () => {
    expect(week.carriedOutCents).toBe(-132_000);
    expect(week.exceptions.map((problem) => problem.kind)).toContain('negative');
    expect(week.exceptions.at(-1)?.words).toContain('carries to next week');
  });

  it('starts the next week with it', () => {
    const next = draft({
      loads: [load({ loadedMiles: 2_000, emptyMiles: 0 })],
      carriedInCents: -132_000,
    });

    // 2,000 miles at 60¢ is $1,200.00, less the $1,320.00 brought forward:
    // still $120.00 short.
    expect(next.grossCents).toBe(120_000);
    expect(next.netCents).toBe(0);
    expect(next.carriedOutCents).toBe(-12_000);
  });
});

// ---------------------------------------------------------------------------
// The exceptions
// ---------------------------------------------------------------------------
describe('a load with no proof of delivery', () => {
  const missing = draft({ loads: [load({ hasPod: false })] });

  it('is held out, because a carrier cannot invoice it yet', () => {
    expect(missing.grossCents).toBe(0);
    expect(missing.heldLoadIds).toEqual(['l1']);
    expect(missing.exceptions[0]?.kind).toBe('no_pod');
  });

  it('is paid when the office says to pay it anyway', () => {
    const included = draft({
      loads: [load({ hasPod: false, loadedMiles: 500, emptyMiles: 120 })],
      includeAnyway: ['l1'],
    });

    expect(included.grossCents).toBe(37_200);
    expect(included.heldLoadIds).toEqual([]);
    expect(included.exceptions).toEqual([]);
  });
});

describe('a load delivered before this driver had a pay profile', () => {
  it('is held out and says what to do about it', () => {
    const week = draft({
      profiles: [profile({ effectiveFrom: '2026-11-28' })],
    });

    expect(week.heldLoadIds).toEqual(['l1']);
    expect(week.exceptions[0]?.kind).toBe('no_profile');
    expect(week.exceptions[0]?.words).toContain('Set one up');
  });
});

describe('pay that changed in the middle of a week', () => {
  const before = profile({ id: 'old', rateCents: 55, effectiveFrom: '2026-01-01', effectiveTo: '2026-11-25' });
  const after = profile({ id: 'new', rateCents: 65, effectiveFrom: '2026-11-26' });

  /**
   * 400 miles on the 24th at 55¢ = $220.00; 400 on the 27th at 65¢ = $260.00.
   * Gross $480.00, and somebody is told it was worked out two ways.
   */
  const week = draft({
    loads: [
      load({ loadId: 'a', loadNumber: '1041', deliveredOn: '2026-11-24', loadedMiles: 400 }),
      load({ loadId: 'b', loadNumber: '1042', deliveredOn: '2026-11-27', loadedMiles: 400 }),
    ],
    profiles: [before, after],
  });

  it('pays each load at the rate in force when it was delivered', () => {
    expect(week.lines[0]?.amountCents).toBe(22_000);
    expect(week.lines[1]?.amountCents).toBe(26_000);
    expect(week.grossCents).toBe(48_000);
  });

  it('flags that the rate moved', () => {
    expect(week.exceptions.map((problem) => problem.kind)).toContain('profile_changed');
  });
});

describe('the minimum a driver was promised', () => {
  it('tops a thin week up to it', () => {
    // 200 miles at 60¢ is $120.00 against an $800.00 floor: $680.00 added.
    const week = draft({
      loads: [load({ loadedMiles: 200 })],
      profiles: [profile({ minimumCents: 80_000 })],
    });

    expect(week.grossCents).toBe(80_000);
    expect(week.lines.at(-1)?.description).toContain('Minimum pay guarantee');
    expect(week.lines.at(-1)?.amountCents).toBe(68_000);
  });

  it('leaves a good week alone', () => {
    const week = draft({
      loads: [load({ loadedMiles: 2_000 })],
      profiles: [profile({ minimumCents: 80_000 })],
    });

    expect(week.grossCents).toBe(120_000);
    expect(week.lines.some((line) => line.kind === 'adjustment')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The pieces
// ---------------------------------------------------------------------------
describe('which profile pays a load', () => {
  const old = profile({ id: 'old', effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30' });
  const current = profile({ id: 'current', effectiveFrom: '2026-07-01' });

  it('is the one in force on the day it was delivered', () => {
    expect(profileOn([old, current], '2026-03-15')?.id).toBe('old');
    expect(profileOn([old, current], '2026-11-25')?.id).toBe('current');
  });

  it('is nothing at all before the first one', () => {
    expect(profileOn([old, current], '2025-12-31')).toBeNull();
  });
});

describe('one load on its own', () => {
  it('rounds to the cent, never to the dollar', () => {
    // 28% of $1,234.56 is $345.6768 -> $345.68.
    const earning = earningForLoad(
      load({ linehaulCents: 123_456, otherBilledCents: 0 }),
      profile({ basis: 'percent', rateCents: 0, percentBp: 2_800 }),
      'all_billed',
    );

    expect(earning.cents).toBe(34_568);
  });

  it('rounds an hourly half-hour the same way', () => {
    expect(hourlyEarning(37.5, 2_350).cents).toBe(88_125);
  });
});

describe('the totals at the bottom', () => {
  it('always reconcile: gross less deductions plus what was carried in', () => {
    const sums = totals(
      [
        { kind: 'earning', loadId: null, description: 'a', amountCents: 100_000, source: 'auto' },
        { kind: 'reimbursement', loadId: null, description: 'b', amountCents: 12_500, source: 'auto' },
        { kind: 'deduction', loadId: null, description: 'c', amountCents: -4_500, source: 'auto' },
        { kind: 'advance', loadId: null, description: 'd', amountCents: -30_000, source: 'auto' },
      ],
      -1_000,
    );

    expect(sums.grossCents).toBe(112_500);
    expect(sums.deductionsCents).toBe(34_500);
    expect(sums.netCents).toBe(77_000);
    expect(sums.carriedOutCents).toBe(0);
  });
});

describe('the week that just closed', () => {
  it('is Monday to Sunday when the week ends on a Sunday', () => {
    // Monday 30 November 2026, the morning the job runs.
    expect(lastClosedWeek('2026-11-30', 0)).toEqual({
      periodStart: '2026-11-23',
      periodEnd: '2026-11-29',
    });
  });

  it('is never the week that is still running', () => {
    // Asked on the Sunday itself, the week that closed is the one before.
    expect(lastClosedWeek('2026-11-29', 0).periodEnd).toBe('2026-11-22');
  });

  it('follows a carrier who closes on a Friday', () => {
    // Friday is 5. Asked on Saturday 28 November 2026.
    expect(lastClosedWeek('2026-11-28', 5)).toEqual({
      periodStart: '2026-11-21',
      periodEnd: '2026-11-27',
    });
  });

  it('reads as a date range on the statement', () => {
    expect(periodWords('2026-11-23', '2026-11-29')).toBe('Nov 23 – Nov 29');
  });
});

describe('the week a day falls in', () => {
  it('is the Monday-to-Sunday week around it', () => {
    // Wednesday 25 November 2026.
    expect(weekContaining('2026-11-25', 0)).toEqual({
      periodStart: '2026-11-23',
      periodEnd: '2026-11-29',
    });
  });

  it('counts the last day of the week as that week, not the next', () => {
    expect(weekContaining('2026-11-29', 0).periodStart).toBe('2026-11-23');
  });

  it('follows a carrier who ends their week on a Friday', () => {
    // Friday is 5; Saturday 28 November belongs to the week ending 4 December.
    expect(weekContaining('2026-11-28', 5)).toEqual({
      periodStart: '2026-11-28',
      periodEnd: '2026-12-04',
    });
  });
});
