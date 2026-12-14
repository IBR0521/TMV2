import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import type { Json } from '@/server/db/database.types';
import { getLoad, saveLoad } from '@/server/services/loads';
import { useTheReading } from '@/server/services/rate-con';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Using a refused reading, against real rows.
 *
 * The button made the stops and left the rest of the document on the page for
 * somebody to copy out: the broker, their reference, the miles, the money. A
 * load came out with seven stops and an estimate stuck at zero, because the
 * estimate is miles times a rate and nobody had typed the miles.
 *
 * It now takes the lot — but only into fields the load has not got, and only
 * the parts the checker found no problem with. These two tests are that
 * sentence: everything lands, and a broken piece does not.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;

function ctxFor(held: Carrier): Ctx {
  const person = held.people.owner;
  return {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'owner',
    db: person.db,
    companyId: held.companyId,
    role: 'owner',
    driverId: null,
  };
}

const STOPS = [
  {
    type: 'pickup',
    name: 'Tyson Foods Dock 4',
    address: '2200 W Don Tyson Pkwy',
    city: 'Springdale',
    state: 'AR',
    zip: '72762',
    apptStart: '2026-12-02T08:00',
    apptEnd: null,
    reference: 'PU-5521',
  },
  {
    type: 'delivery',
    name: 'Kroger DC 42',
    address: '1014 Vine St',
    city: 'Cincinnati',
    state: 'OH',
    zip: '45202',
    apptStart: '2026-12-03T14:00',
    apptEnd: null,
    reference: 'DL-8830',
  },
];

/** A reading on the load, refused, holding whatever the test wants to try. */
async function readingOn(loadId: string, draft: Json): Promise<void> {
  const { data: file, error: fileError } = await admin
    .from('files')
    .insert({
      company_id: carrier.companyId,
      storage_path: `${carrier.companyId}/${loadId}/rate-con.pdf`,
      mime: 'application/pdf',
      size_bytes: 1_024,
      uploaded_by: carrier.people.owner.userId,
    })
    .select('id')
    .single();

  if (fileError !== null) throw new Error(`the file could not be made: ${fileError.message}`);

  const { error } = await admin.from('documents').insert({
    company_id: carrier.companyId,
    file_id: file.id,
    load_id: loadId,
    kind: 'rate_con',
    extraction_status: 'failed',
    extracted: { draft },
    uploaded_by: carrier.people.owner.userId,
  });

  if (error !== null) throw new Error(`the reading could not be put on the load: ${error.message}`);
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'reading');
  ctx = ctxFor(carrier);
}, 120_000);

describe('using a refused reading', () => {
  it('puts the stops, the broker, the reference, the miles and the money on an empty load', async () => {
    const loadId = await saveLoad(ctx, {
      customerId: null,
      brokerRef: null,
      totalMiles: null,
      emptyMiles: null,
      notes: null,
    });

    await readingOn(loadId, {
      brokerName: 'Lone Star Logistics',
      brokerMcNumber: '884210',
      brokerRef: 'LSL-41022',
      totalRate: 2_712,
      totalRateCents: 271_200,
      totalMiles: 712,
      // Adds up to the printed total, so the money is not what was wrong.
      charges: [
        { kind: 'linehaul', description: null, amountCents: 252_000 },
        { kind: 'fuel_surcharge', description: null, amountCents: 19_200 },
      ],
      stops: STOPS,
      uncertain: [],
    });

    const used = await useTheReading(ctx, loadId);
    expect(used.stops).toBe(2);
    expect(used.filled).toEqual(['the broker', 'their reference', 'the miles', 'the money']);

    const detail = await getLoad(ctx, loadId);
    if (detail === null) throw new Error('the load went missing');

    expect(detail.load.totalMiles).toBe(712);
    expect(detail.load.brokerRef).toBe('LSL-41022');
    expect(detail.load.customerId).not.toBeNull();
    // The whole point of the miles: an estimate that is no longer zero.
    expect(detail.load.estimate.driverCents).toBeGreaterThan(0);
    expect(detail.load.estimate.fuelCents).toBeGreaterThan(0);

    const revenue = detail.charges
      .filter((charge) => charge.billCustomer)
      .reduce((sum, charge) => sum + charge.amountCents, 0);
    expect(revenue).toBe(271_200);
  }, 120_000);

  it('leaves off the pieces the reading got wrong, and puts on the rest', async () => {
    const loadId = await saveLoad(ctx, {
      customerId: null,
      brokerRef: null,
      totalMiles: null,
      emptyMiles: null,
      notes: null,
    });

    await readingOn(loadId, {
      brokerName: 'Gulf Coast Brokerage',
      brokerMcNumber: null,
      brokerRef: 'GCB-7',
      totalRate: 3_000,
      totalRateCents: 300_000,
      // Nobody drives this far. The checker says so, so it stays off.
      totalMiles: 64_000,
      // $1,900 of lines under a $3,000 total: the money is what was wrong.
      charges: [{ kind: 'linehaul', description: null, amountCents: 190_000 }],
      stops: STOPS,
      uncertain: [],
    });

    const used = await useTheReading(ctx, loadId);
    expect(used.stops).toBe(2);
    expect(used.filled).toEqual(['the broker', 'their reference']);

    const detail = await getLoad(ctx, loadId);
    if (detail === null) throw new Error('the load went missing');

    expect(detail.load.brokerRef).toBe('GCB-7');
    // Neither the mileage nobody could drive nor the money that does not add up.
    expect(detail.load.totalMiles).toBeNull();
    expect(detail.charges).toHaveLength(0);
  }, 120_000);

  it('never writes over a figure somebody has already typed', async () => {
    const loadId = await saveLoad(ctx, {
      customerId: null,
      brokerRef: 'TYPED-BY-HAND',
      totalMiles: 500,
      emptyMiles: null,
      notes: null,
    });

    await readingOn(loadId, {
      brokerName: 'Prairie Freight',
      brokerMcNumber: null,
      brokerRef: 'PF-0001',
      totalRate: 1_000,
      totalRateCents: 100_000,
      totalMiles: 712,
      charges: [{ kind: 'linehaul', description: null, amountCents: 100_000 }],
      stops: STOPS,
      uncertain: [],
    });

    const used = await useTheReading(ctx, loadId);
    expect(used.filled).toEqual(['the broker', 'the money']);

    const detail = await getLoad(ctx, loadId);
    if (detail === null) throw new Error('the load went missing');

    expect(detail.load.brokerRef).toBe('TYPED-BY-HAND');
    expect(detail.load.totalMiles).toBe(500);
  }, 120_000);
});
