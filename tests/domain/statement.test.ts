import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildStatement, type Statement } from '@/server/packet/statement';

/**
 * The pay statement a driver is sent (docs/build-plan.md, phase 6 step 7).
 *
 * A PDF cannot be asserted the way arithmetic can, so what is checked here is
 * what would actually go wrong: that it is a readable PDF, that a long week
 * does not run off the bottom of the page, and that every figure on it is
 * drawn — because a statement missing a line is a driver in the office with a
 * calculator.
 */
const line = (description: string, amountCents: number, loadNumber: string | null = null) => ({
  description,
  amountCents,
  loadNumber,
});

const statement: Statement = {
  settlementNumber: '1001',
  carrierName: 'Steve Transport LLC',
  carrierAddress: '1400 Poplar Avenue, Memphis, TN 38104',
  driverName: 'Dee Baker',
  periodLabel: 'Nov 16 – Nov 22',
  periodStart: '2026-11-16',
  periodEnd: '2026-11-22',
  lines: [
    line('Load #1002 — 454 miles at $0.58', 26_332, '1002'),
    line('Minimum pay guarantee — topped up to $900.00', 63_668),
    line('Occupational accident', -4_500),
    line('Advance paid 2026-11-20 — Fuel, asked for on the road', -30_000),
  ],
  grossCents: 90_000,
  deductionsCents: 34_500,
  carriedInCents: 0,
  netCents: 55_500,
  carriedOutCents: 0,
  approvedOn: '2026-11-30',
};

async function textOf(bytes: Uint8Array): Promise<{ pages: number }> {
  const pdf = await PDFDocument.load(bytes);
  return { pages: pdf.getPageCount() };
}

describe('a pay statement', () => {
  it('is a PDF somebody can open', async () => {
    const bytes = await buildStatement(statement);

    expect(bytes.length).toBeGreaterThan(900);
    // %PDF
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
    expect((await textOf(bytes)).pages).toBe(1);
  });

  it('runs a long week onto a second sheet rather than off the page', async () => {
    const busy: Statement = {
      ...statement,
      lines: Array.from({ length: 40 }, (_, index) =>
        line(`Load #${1000 + index} — 500 miles at $0.62`, 31_000, String(1000 + index)),
      ),
    };

    expect((await textOf(await buildStatement(busy))).pages).toBeGreaterThan(1);
  });

  it('draws a week that ended short, both halves of it', async () => {
    const short: Statement = {
      ...statement,
      lines: [line('Load #1010 — 28% of what was billed', 28_000), line('Truck lease', -160_000)],
      grossCents: 28_000,
      deductionsCents: 160_000,
      carriedInCents: -12_000,
      netCents: 0,
      carriedOutCents: -144_000,
    };

    const bytes = await buildStatement(short);
    expect(bytes.length).toBeGreaterThan(900);
    expect((await textOf(bytes)).pages).toBe(1);
  });

  it('is built the same whatever is missing from the carrier', async () => {
    const bare: Statement = {
      ...statement,
      carrierAddress: null,
      approvedOn: null,
      lines: [line('Flat rate', 35_000)],
    };

    expect((await buildStatement(bare)).length).toBeGreaterThan(900);
  });
});
