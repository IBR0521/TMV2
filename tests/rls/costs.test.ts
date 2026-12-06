import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { buildQuarter, getIftaReport, iftaCsv, listIftaReports } from '@/server/services/ifta';
import { importSheet } from '@/server/services/imports';
import {
  listExpenses,
  listFuel,
  matchFuel,
  saveExpense,
  truckCosts,
} from '@/server/services/costs';
import { matchImportedFuel } from '../../worker/actions/match-fuel';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Costs, fuel and the quarter, against real rows.
 *
 * docs/build-plan.md, phase 7 "done when": "48 sample fuel purchases import,
 * with unmatched ones shown first" and "an IFTA quarter built from a fixture
 * matches a hand calculation, including a state with a credit".
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;
let truckId: string;
let secondTruckId: string;

const QUARTER = { year: 2026, quarter: 3 };

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Costs');
  const person = carrier.people.owner;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: carrier.companyId,
    role: 'owner',
    driverId: null,
  };

  // Two trucks, numbered the way a carrier does: the fuel card will write
  // them its own way.
  const { data: trucks } = await admin
    .from('trucks')
    .insert([
      { company_id: carrier.companyId, unit_number: '117' },
      { company_id: carrier.companyId, unit_number: '0208' },
    ])
    .select('id, unit_number');

  truckId = trucks!.find((truck) => truck.unit_number === '117')!.id;
  secondTruckId = trucks!.find((truck) => truck.unit_number === '0208')!.id;

  // The fixture carrier comes with a cost and a tank of its own; these tests
  // count their own rows.
  await admin.from('fuel_purchases').delete().eq('company_id', carrier.companyId);
  await admin.from('expenses').delete().eq('company_id', carrier.companyId);
  await admin.from('ifta_reports').delete().eq('company_id', carrier.companyId);
}, 120_000);

describe('a cost somebody types in', () => {
  it('is listed with what it belongs to', async () => {
    await saveExpense(ctx, {
      category: 'tolls',
      spentOn: '2026-09-18',
      amountCents: 4_280,
      vendor: 'Oklahoma Turnpike',
      note: null,
      truckId,
      driverId: null,
      loadId: null,
      reimburseDriver: false,
      deductDriver: false,
    });

    const rows = await listExpenses(ctx, '2026-01-01');
    const toll = rows.find((row) => row.vendor === 'Oklahoma Turnpike');

    expect(toll?.amountCents).toBe(4_280);
    expect(toll?.unit).toBe('117');
    expect(toll?.settlementNumber).toBeNull();
  }, 120_000);

  it('cannot be both paid back to a driver and charged to them', async () => {
    await expect(
      saveExpense(ctx, {
        category: 'repair',
        spentOn: '2026-09-18',
        amountCents: 20_000,
        vendor: 'A shop',
        note: null,
        truckId,
        driverId: carrier.fleet.driverId,
        loadId: null,
        reimburseDriver: true,
        deductDriver: true,
      }),
    ).rejects.toThrow(/either paid back/);
  }, 120_000);

  it('will not be paid back to nobody', async () => {
    await expect(
      saveExpense(ctx, {
        category: 'tires',
        spentOn: '2026-09-18',
        amountCents: 60_000,
        vendor: 'A tyre shop',
        note: null,
        truckId,
        driverId: null,
        loadId: null,
        reimburseDriver: true,
        deductDriver: false,
      }),
    ).rejects.toThrow(/which driver/);
  }, 120_000);
});

/**
 * A fuel-card file, as one arrives: the card writes the unit its own way, a
 * few rows are for a truck nobody has set up, and the same file gets imported
 * twice by somebody who was not sure the first one worked.
 */
describe('48 fuel purchases from a card file', () => {
  const mapping = {
    'Transaction Date': 'bought_on',
    'Site State': 'state',
    'Net Gallons': 'gallons',
    'Net Cost': 'amount_cents',
    'Vehicle #': 'card_unit',
    'Site Name': 'vendor',
    'Transaction #': 'reference',
  };

  const sheet = Array.from({ length: 48 }, (_, index) => {
    // Thirty-six for unit 117 as "TRK117", eight for 0208 as "208", and four
    // for a truck that is not on the fleet.
    const unit = index < 36 ? 'TRK117' : index < 44 ? '208' : '999';
    const state = ['TN', 'GA', 'TX', 'AL'][index % 4] as string;

    return {
      'Transaction Date': `09/${String((index % 28) + 1).padStart(2, '0')}/2026`,
      'Site State': state,
      'Net Gallons': '100.000',
      'Net Cost': '$350.00',
      'Vehicle #': unit,
      'Site Name': "Love's Travel Stop",
      'Transaction #': `WEX-${1000 + index}`,
    };
  });

  it('imports every row, and refuses the same file twice', async () => {
    const first = await importSheet(ctx, 'fuel', mapping, sheet);

    expect(first.created).toBe(48);
    expect(first.problems).toEqual([]);

    const again = await importSheet(ctx, 'fuel', mapping, sheet);
    expect(again.created).toBe(0);
    expect(again.skipped).toBe(48);
  }, 120_000);

  /**
   * What is asserted is the state afterwards, not how many rows this
   * particular call moved: the worker may be running beside the tests and
   * have matched some of them already, which is the system working.
   */
  it('puts them on the trucks the card named, however it spelled them', async () => {
    const result = await matchImportedFuel(carrier.companyId);

    expect(result.unmatched).toBe(4);

    const rows = await listFuel(ctx, '2026-01-01');
    expect(rows.filter((row) => row.unit === '117')).toHaveLength(36);
    expect(rows.filter((row) => row.unit === '0208')).toHaveLength(8);
  }, 120_000);

  it('leaves the ones it cannot place, with the card’s own unit on them', async () => {
    const waiting = (await listFuel(ctx, '2026-01-01')).filter((row) => row.unmatched);

    expect(waiting).toHaveLength(4);
    expect(waiting.every((row) => row.cardUnit === '999')).toBe(true);
  }, 120_000);

  it('is put right in one click by somebody who knows the fleet', async () => {
    const waiting = (await listFuel(ctx, '2026-01-01')).filter((row) => row.unmatched);

    await matchFuel(ctx, waiting[0]!.id, secondTruckId);

    const after = (await listFuel(ctx, '2026-01-01')).filter((row) => row.unmatched);
    expect(after).toHaveLength(3);
  }, 120_000);
});

/**
 * The quarter, from the fuel above and miles entered by hand.
 *
 * 4,800 gallons bought in all and 28,800 miles driven, so the fleet does 6
 * miles a gallon exactly and every figure can be checked on paper.
 */
describe('an IFTA quarter', () => {
  beforeAll(async () => {
    // Rates, as a published file would load them.
    await admin.from('ifta_tax_rates').upsert(
      [
        { state: 'TN', year: 2026, quarter: 3, rate: 0.27, source: 'test fixture' },
        { state: 'GA', year: 2026, quarter: 3, rate: 0.326, source: 'test fixture' },
        { state: 'TX', year: 2026, quarter: 3, rate: 0.2, source: 'test fixture' },
        // AL is deliberately missing: a jurisdiction with miles and no rate.
      ],
      { onConflict: 'state,year,quarter' },
    );

    const { data: load } = await admin
      .from('loads')
      .insert({
        company_id: carrier.companyId,
        load_number: `IFTA-${Math.random().toString(36).slice(2, 8)}`,
        status: 'delivered',
        truck_id: truckId,
        driver_id: carrier.fleet.driverId,
        delivered_at: '2026-09-20T18:00:00Z',
        total_miles: 28_800,
      })
      .select('id')
      .single();

    await admin.from('load_state_miles').insert([
      { company_id: carrier.companyId, load_id: load!.id, state: 'TN', miles: 10_080 },
      { company_id: carrier.companyId, load_id: load!.id, state: 'GA', miles: 7_920 },
      { company_id: carrier.companyId, load_id: load!.id, state: 'TX', miles: 6_480 },
      { company_id: carrier.companyId, load_id: load!.id, state: 'AL', miles: 4_320 },
    ]);
  }, 120_000);

  it('works out the fleet’s own miles per gallon', async () => {
    const id = await buildQuarter(ctx, QUARTER);
    const detail = await getIftaReport(ctx, id);

    expect(detail?.quarter.totalMiles).toBe(28_800);
    expect(detail?.quarter.totalGallons).toBe(4_800);
    expect(detail?.quarter.fleetMpg).toBe(6);
    expect(detail?.quarter.mpgEstimated).toBe(false);
  }, 120_000);

  it('matches the hand calculation, credit and all', async () => {
    const [report] = await listIftaReports(ctx);
    const detail = await getIftaReport(ctx, report!.id);
    const line = (state: string) => detail?.quarter.lines.find((entry) => entry.state === state);

    // TN: 10,080 miles -> 1,680 gal burned; 1,200 bought at 27¢ = $129.60 due.
    expect(line('TN')?.taxableGallons).toBe(1_680);
    expect(line('TN')?.purchasedGallons).toBe(1_200);
    expect(line('TN')?.taxCents).toBe(12_960);

    // GA: 7,920 -> 1,320 burned; 1,200 bought at 32.6¢ = $39.12 due.
    expect(line('GA')?.taxCents).toBe(3_912);

    // TX: 6,480 -> 1,080 burned; 1,200 bought at 20¢ = $24.00 CREDIT.
    expect(line('TX')?.taxCents).toBe(-2_400);

    // AL has miles and no published rate: reported, never guessed at.
    expect(line('AL')?.rate).toBeNull();
    expect(line('AL')?.taxCents).toBe(0);
    expect(detail?.quarter.missingRates).toEqual(['AL']);

    // $129.60 + $39.12 - $24.00 = $144.72 owed in all.
    expect(detail?.quarter.netTaxCents).toBe(14_472);
  }, 120_000);

  it('exports as a CSV somebody types into a state portal', async () => {
    const [report] = await listIftaReports(ctx);
    const detail = await getIftaReport(ctx, report!.id);
    const csv = iftaCsv(detail!);

    expect(csv.split('\n')[0]).toContain('Jurisdiction');
    expect(csv).toContain('"TN"');
    expect(csv).toContain('"Total"');
  }, 120_000);
});

describe('what a truck costs to run', () => {
  it('is its fuel and everything else over the miles it delivered', async () => {
    const costs = await truckCosts(ctx, '2026-01-01');
    const mine = costs.find((row) => row.truckId === truckId);

    // 36 purchases at $350, plus a $42.80 toll.
    expect(mine?.fuelCents).toBe(36 * 35_000);
    expect(mine?.otherCents).toBe(4_280);
    expect(mine?.miles).toBe(28_800);
    expect(mine?.centsPerMile).toBe(Math.round((36 * 35_000 + 4_280) / 28_800));
  }, 120_000);
});

describe('a driver', () => {
  it('sees a cost they are owed, and nothing else of the carrier’s', async () => {
    await saveExpense(ctx, {
      category: 'parking',
      spentOn: '2026-09-22',
      amountCents: 3_500,
      vendor: 'A truck stop',
      note: null,
      truckId,
      driverId: carrier.fleet.driverId,
      loadId: null,
      reimburseDriver: true,
      deductDriver: false,
    });

    const { data } = await carrier.people.driver.db
      .from('expenses')
      .select('id, amount_cents, reimburse_driver');

    expect(data).toHaveLength(1);
    expect(data?.[0]?.amount_cents).toBe(3_500);
  }, 120_000);

  it('sees no fuel and no returns at all', async () => {
    for (const table of ['fuel_purchases', 'ifta_reports'] as const) {
      const { data } = await carrier.people.driver.db.from(table).select('id');
      expect(data ?? []).toEqual([]);
    }
  }, 120_000);
});
