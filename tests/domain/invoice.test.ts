import { describe, expect, it } from 'vitest';
import {
  agingBucket,
  balanceCents,
  detentionCents,
  detentionDescription,
  fuelSurchargeCents,
  isOverdue,
  linesTotalCents,
  resolveTaxes,
  statusAfterPayment,
  taxApplies,
  type TaxDefaults,
  type TaxRule,
} from '@/domain/invoice';

/**
 * Worked examples, as the build plan asks for. The tax ones are the cases v1
 * got wrong first: an invoice whose subtotal, tax and total do not add up is
 * one a broker sends back, and nobody notices until it has happened for a
 * month.
 */
const noTax: TaxDefaults = { enabled: false, rate: 0, name: 'Tax', inclusive: false };

const rule = (over: Partial<TaxRule> = {}): TaxRule => ({
  name: 'State tax',
  kind: 'percentage',
  rate: 8.25,
  amountCents: 0,
  appliesTo: 'all',
  states: [],
  customerIds: [],
  ...over,
});

describe('an invoice with no tax, which is most of them', () => {
  it('is the amount, untouched', () => {
    const taxes = resolveTaxes({ amountCents: 271_200, rules: [], defaults: noTax });

    expect(taxes).toEqual({
      subtotalCents: 271_200,
      taxCents: 0,
      totalCents: 271_200,
      lines: [],
      inclusive: false,
    });
  });
});

describe('tax added on top', () => {
  it('works it out on the amount and adds it', () => {
    const taxes = resolveTaxes({ amountCents: 100_000, rules: [rule()], defaults: noTax });

    expect(taxes.subtotalCents).toBe(100_000);
    expect(taxes.taxCents).toBe(8_250);
    expect(taxes.totalCents).toBe(108_250);
  });

  it('adds a fixed charge as itself', () => {
    const taxes = resolveTaxes({
      amountCents: 100_000,
      rules: [rule({ name: 'Levy', kind: 'fixed', rate: 0, amountCents: 1_500 })],
      defaults: noTax,
    });

    expect(taxes.taxCents).toBe(1_500);
    expect(taxes.totalCents).toBe(101_500);
  });

  it('adds several, in the order they were given', () => {
    const taxes = resolveTaxes({
      amountCents: 200_000,
      rules: [rule({ name: 'State', rate: 6 }), rule({ name: 'City', rate: 2 })],
      defaults: noTax,
    });

    expect(taxes.lines.map((line) => line.name)).toEqual(['State', 'City']);
    expect(taxes.taxCents).toBe(12_000 + 4_000);
    expect(taxes.totalCents).toBe(216_000);
  });
});

/**
 * The case v1 fixed twice. The amount already contains the tax, so the
 * pre-tax subtotal has to be backed out before anything else happens.
 */
describe('tax already in the figure', () => {
  const inclusive: TaxDefaults = { enabled: true, rate: 10, name: 'Tax', inclusive: true };

  it('backs the subtotal out rather than taxing the gross', () => {
    const taxes = resolveTaxes({ amountCents: 110_000, rules: [], defaults: inclusive });

    // $1,100 including 10% is $1,000 plus $100 — not $1,100 plus $110.
    expect(taxes.subtotalCents).toBe(100_000);
    expect(taxes.taxCents).toBe(10_000);
    expect(taxes.totalCents).toBe(110_000);
  });

  it('backs it out before working the lines, when there are rules', () => {
    const taxes = resolveTaxes({
      amountCents: 110_000,
      rules: [rule({ name: 'State', rate: 10 })],
      defaults: inclusive,
    });

    expect(taxes.subtotalCents).toBe(100_000);
    expect(taxes.lines[0]?.amountCents).toBe(10_000);
  });

  it('takes a fixed charge off before dividing', () => {
    const taxes = resolveTaxes({
      amountCents: 111_500,
      rules: [
        rule({ name: 'State', rate: 10 }),
        rule({ name: 'Levy', kind: 'fixed', rate: 0, amountCents: 1_500 }),
      ],
      defaults: inclusive,
    });

    // ($1,115 - $15) / 1.10 = $1,000.
    expect(taxes.subtotalCents).toBe(100_000);
    expect(taxes.totalCents).toBe(111_500);
  });

  // The second fix: the three numbers on the invoice have to agree, even when
  // rounding each line separately would leave them a cent apart.
  it('always reconciles, whatever the rounding does', () => {
    for (const amountCents of [100_001, 33_333, 999_999, 7, 250_003]) {
      const taxes = resolveTaxes({
        amountCents,
        rules: [rule({ name: 'A', rate: 7.375 }), rule({ name: 'B', rate: 1.125 })],
        defaults: inclusive,
      });

      expect(taxes.subtotalCents + taxes.taxCents).toBe(taxes.totalCents);
      expect(taxes.totalCents).toBe(amountCents);
    }
  });

  it('reconciles when tax is added on top too', () => {
    for (const amountCents of [100_001, 33_333, 999_999, 7]) {
      const taxes = resolveTaxes({
        amountCents,
        rules: [rule({ name: 'A', rate: 7.375 })],
        defaults: noTax,
      });

      expect(taxes.subtotalCents + taxes.taxCents).toBe(taxes.totalCents);
    }
  });
});

describe('which tax applies to whom', () => {
  it('covers everybody, or one state, or one customer', () => {
    expect(taxApplies(rule(), {})).toBe(true);

    const texas = rule({ appliesTo: 'states', states: ['TX', 'OK'] });
    expect(taxApplies(texas, { stateCode: 'tx' })).toBe(true);
    expect(taxApplies(texas, { stateCode: 'GA' })).toBe(false);
    expect(taxApplies(texas, {})).toBe(false);

    const theirs = rule({ appliesTo: 'customers', customerIds: ['c1'] });
    expect(taxApplies(theirs, { customerId: 'c1' })).toBe(true);
    expect(taxApplies(theirs, { customerId: 'c2' })).toBe(false);
    expect(taxApplies(theirs, {})).toBe(false);
  });

  it('leaves the amount alone when a rule covers somebody else', () => {
    const taxes = resolveTaxes({
      amountCents: 100_000,
      rules: [rule({ appliesTo: 'states', states: ['TX'] })],
      defaults: noTax,
      where: { stateCode: 'GA' },
    });

    expect(taxes.totalCents).toBe(100_000);
    expect(taxes.lines).toEqual([]);
  });
});

describe('detention', () => {
  // Straight hours by the rate: no minimum, no rounding up to the next hour.
  // Neither was ever agreed with a broker, and inventing one gets short-paid.
  it('is the hours waited past free time, at the hourly rate', () => {
    expect(detentionCents({ overMinutes: 120 })).toBe(15_000);
    expect(detentionCents({ overMinutes: 90 })).toBe(11_250);
    expect(detentionCents({ overMinutes: 45, centsPerHour: 10_000 })).toBe(7_500);
  });

  it('is nothing when the truck was not kept', () => {
    expect(detentionCents({ overMinutes: 0 })).toBe(0);
    expect(detentionCents({ overMinutes: -30 })).toBe(0);
  });

  it('says on the line how it was worked out', () => {
    expect(detentionDescription({ overMinutes: 150 })).toBe('Detention (2.5h @ $75/hr)');
    expect(detentionDescription({ overMinutes: 60, centsPerHour: 6_000 })).toBe(
      'Detention (1.0h @ $60/hr)',
    );
  });
});

describe('the fuel surcharge', () => {
  const load = { linehaulCents: 252_000, miles: 790 };

  it('is whatever the rate con printed, over any setting of ours', () => {
    expect(
      fuelSurchargeCents({ method: 'percentage', percent: 20 }, { ...load, printedCents: 19_200 }),
    ).toBe(19_200);
  });

  it('is a percentage of the linehaul, a flat fee, or so much a mile', () => {
    expect(fuelSurchargeCents({ method: 'percentage', percent: 12.5 }, load)).toBe(31_500);
    expect(fuelSurchargeCents({ method: 'flat', amountCents: 20_000 }, load)).toBe(20_000);
    expect(fuelSurchargeCents({ method: 'per_mile', centsPerMile: 54 }, load)).toBe(42_660);
  });

  it('is nothing when there is nothing to work from', () => {
    expect(fuelSurchargeCents({ method: 'none' }, load)).toBe(0);
    expect(fuelSurchargeCents({ method: 'percentage', percent: 0 }, load)).toBe(0);
    expect(
      fuelSurchargeCents({ method: 'percentage', percent: 10 }, { ...load, linehaulCents: 0 }),
    ).toBe(0);
  });
});

describe('what is owed', () => {
  it('adds the lines up', () => {
    expect(
      linesTotalCents([
        { kind: 'linehaul', description: 'Linehaul', amountCents: 252_000 },
        { kind: 'fuel_surcharge', description: 'Fuel', amountCents: 19_200 },
        { kind: 'detention', description: 'Detention', amountCents: 11_250 },
      ]),
    ).toBe(282_450);
  });

  it('is what is left after the money put against it', () => {
    expect(balanceCents(282_450, 100_000)).toBe(182_450);
    expect(balanceCents(282_450, 282_450)).toBe(0);
  });

  /**
   * One whole invoice, the way a broker reads it: the rate, the fuel, the
   * hours the dock kept the truck, and the lumper the driver paid in cash at
   * that dock. The lumper is the one a carrier most often eats, because it
   * happens away from the office — so it is worth a worked example of its
   * own (docs/build-plan.md, phase 5 "done when").
   */
  it('carries a lumper the driver paid, at what the receipt said', () => {
    const linehaul = 252_000;
    const fuel = fuelSurchargeCents(
      { method: 'percentage', percent: 7.5 },
      { linehaulCents: linehaul, miles: 612 },
    );
    const detention = detentionCents({ overMinutes: 150 });
    const lumper = 12_500;

    expect(fuel).toBe(18_900);
    expect(detention).toBe(18_750);

    const lines = [
      { kind: 'linehaul' as const, description: 'Linehaul', amountCents: linehaul },
      { kind: 'fuel_surcharge' as const, description: 'Fuel surcharge', amountCents: fuel },
      {
        kind: 'detention' as const,
        description: detentionDescription({ overMinutes: 150 }),
        amountCents: detention,
      },
      {
        kind: 'lumper' as const,
        description: 'Lumper at Kroger DC 42 paid by Dee Baker',
        amountCents: lumper,
      },
    ];

    // $3,021.50 — and the lumper is on it at exactly what was paid, because
    // a reimbursement marked up is a chargeback waiting to happen.
    expect(linesTotalCents(lines)).toBe(302_150);

    // It goes through the tax resolver like any other figure: a tax-inclusive
    // carrier bills the same total and reports the tax out of it.
    const taxed = resolveTaxes({
      amountCents: linesTotalCents(lines),
      rules: [],
      defaults: { enabled: true, rate: 8.25, name: 'GST', inclusive: true },
    });

    expect(taxed.totalCents).toBe(302_150);
    expect(taxed.subtotalCents + taxed.taxCents).toBe(302_150);
  });
});

describe('where an invoice stands once money arrives', () => {
  const sent = { status: 'sent' as const, totalCents: 100_000 };

  it('is read from the payments, not remembered', () => {
    expect(statusAfterPayment({ ...sent, allocatedCents: 0 })).toBe('sent');
    expect(statusAfterPayment({ ...sent, allocatedCents: 40_000 })).toBe('partly_paid');
    expect(statusAfterPayment({ ...sent, allocatedCents: 100_000 })).toBe('paid');
    // A broker who overpays has still paid it.
    expect(statusAfterPayment({ ...sent, allocatedCents: 120_000 })).toBe('paid');
  });

  it('leaves alone what somebody decided on purpose', () => {
    expect(statusAfterPayment({ status: 'void', totalCents: 100, allocatedCents: 100 })).toBe('void');
    expect(statusAfterPayment({ status: 'draft', totalCents: 100, allocatedCents: 0 })).toBe('draft');
  });
});

describe('aging', () => {
  it('puts an invoice in the column every AR report uses', () => {
    expect(agingBucket('2026-12-31', '2026-11-29')).toBe('current');
    expect(agingBucket('2026-11-29', '2026-11-29')).toBe('current');
    expect(agingBucket('2026-11-28', '2026-11-29')).toBe('1-30');
    expect(agingBucket('2026-10-15', '2026-11-29')).toBe('31-60');
    expect(agingBucket('2026-09-01', '2026-11-29')).toBe('61-90');
    expect(agingBucket('2026-05-01', '2026-11-29')).toBe('90+');
  });

  it('is only overdue if somebody is actually waiting for the money', () => {
    expect(isOverdue('2026-10-01', '2026-11-29', 'sent')).toBe(true);
    expect(isOverdue('2026-10-01', '2026-11-29', 'partly_paid')).toBe(true);
    expect(isOverdue('2026-10-01', '2026-11-29', 'paid')).toBe(false);
    expect(isOverdue('2026-10-01', '2026-11-29', 'draft')).toBe(false);
    expect(isOverdue('2026-10-01', '2026-11-29', 'void')).toBe(false);
  });
});
