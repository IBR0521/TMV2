import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { asDriver, type DriverCtx } from '@/server/services/driver';
import { myLoadsNow, papersOn, recordStop, sendPaper } from '@/server/services/driver-web';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A driver on the website (owner's decision, 15 December 2026).
 *
 * The pages record the same facts the phone does, through the driver's own
 * session, so these run against the real database with RLS on. The worker is
 * not running here, which is the useful part: every fact stays waiting, the
 * way it does for the second or two before the worker takes it in.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let driver: DriverCtx;
let truckId: string;

async function aLoad(number: string, driverId: string): Promise<{ loadId: string; stops: string[] }> {
  const load = await admin
    .from('loads')
    .insert({
      company_id: carrier.companyId,
      load_number: number,
      status: 'dispatched',
      driver_id: driverId,
      truck_id: truckId,
    })
    .select('id')
    .single();
  if (load.error) throw new Error(`load: ${load.error.message}`);

  const stops = await admin
    .from('load_stops')
    .insert([
      { company_id: carrier.companyId, load_id: load.data.id, seq: 1, type: 'pickup', timezone: 'America/Chicago' },
      { company_id: carrier.companyId, load_id: load.data.id, seq: 2, type: 'delivery', timezone: 'America/Chicago' },
    ])
    .select('id, seq')
    .order('seq', { ascending: true });
  if (stops.error) throw new Error(`stops: ${stops.error.message}`);

  return { loadId: load.data.id, stops: stops.data.map((row) => row.id) };
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Website');
  const person = carrier.people.driver;
  const ctx: Ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'driver',
    db: person.db,
    companyId: carrier.companyId,
    role: 'driver',
    driverId: carrier.fleet.driverId,
  };
  driver = asDriver(ctx);

  const truck = await admin.from('trucks').select('id').eq('company_id', carrier.companyId).limit(1).single();
  if (truck.error) throw new Error(`truck: ${truck.error.message}`);
  truckId = truck.data.id;
}, 120_000);

describe('recording a stop from the website', () => {
  it('shows an arrival at once, before the worker has put it on the stop', async () => {
    const { loadId, stops } = await aLoad('WEB-1', carrier.fleet.driverId);

    await recordStop(driver, { loadId, stopId: stops[0]!, kind: 'arrived' }, new Date());

    const { loads, waiting } = await myLoadsNow(driver);
    const load = loads.find((entry) => entry.id === loadId);
    expect(load?.stops.find((stop) => stop.id === stops[0])?.arrivedAt).not.toBeNull();
    expect(waiting).toBeGreaterThanOrEqual(1);

    // And the office's own copy of the stop is untouched until the worker runs.
    const stop = await admin.from('load_stops').select('arrived_at').eq('id', stops[0]!).single();
    expect(stop.data?.arrived_at).toBeNull();
  });

  it('takes only the next thing on the next stop', async () => {
    const { loadId, stops } = await aLoad('WEB-2', carrier.fleet.driverId);

    await expect(
      recordStop(driver, { loadId, stopId: stops[0]!, kind: 'departed' }, new Date()),
    ).rejects.toThrow('moved on');
    await expect(
      recordStop(driver, { loadId, stopId: stops[1]!, kind: 'arrived' }, new Date()),
    ).rejects.toThrow('moved on');

    await recordStop(driver, { loadId, stopId: stops[0]!, kind: 'arrived' }, new Date());
    await expect(
      recordStop(driver, { loadId, stopId: stops[0]!, kind: 'arrived' }, new Date()),
    ).rejects.toThrow('moved on');
    await recordStop(driver, { loadId, stopId: stops[0]!, kind: 'departed' }, new Date());
  });

  it('refuses a colleague’s load', async () => {
    const { loadId, stops } = await aLoad('WEB-3', carrier.fleet.colleagueDriverId);

    await expect(
      recordStop(driver, { loadId, stopId: stops[0]!, kind: 'arrived' }, new Date()),
    ).rejects.toThrow('not yours');
  });
});

describe('sending a paper from the website', () => {
  it('records the same fact the phone does, and lists it as on its way', async () => {
    const { loadId, stops } = await aLoad('WEB-4', carrier.fleet.driverId);
    const id = randomUUID();

    await sendPaper(
      driver,
      { id, sizeBytes: 2048, pages: 2, subject: 'load', loadId, stopId: stops[1]!, kind: 'pod' },
      new Date(),
    );

    const fact = await admin.from('driver_facts').select('kind, load_id, payload').eq('id', id).single();
    expect(fact.data?.kind).toBe('document_captured');
    expect(fact.data?.load_id).toBe(loadId);
    expect(fact.data?.payload).toMatchObject({
      path: `${carrier.companyId}/${id}.pdf`,
      documentKind: 'pod',
      subject: 'load',
      pages: 2,
      sizeBytes: 2048,
    });

    const papers = (await papersOn(driver, [loadId])).get(loadId) ?? [];
    expect(papers).toEqual([
      expect.objectContaining({ id, kind: 'pod', label: 'Proof of delivery', waiting: true }),
    ]);
  });

  it('lists filed papers but never the rate confirmation', async () => {
    const { loadId } = await aLoad('WEB-5', carrier.fleet.driverId);

    for (const kind of ['rate_con', 'bol'] as const) {
      const file = await admin
        .from('files')
        .insert({
          company_id: carrier.companyId,
          storage_path: `${carrier.companyId}/${randomUUID()}.pdf`,
          mime: 'application/pdf',
          size_bytes: 10,
        })
        .select('id')
        .single();
      if (file.error) throw new Error(`file: ${file.error.message}`);
      const document = await admin
        .from('documents')
        .insert({ company_id: carrier.companyId, file_id: file.data.id, kind, load_id: loadId });
      if (document.error) throw new Error(`document: ${document.error.message}`);
    }

    const papers = (await papersOn(driver, [loadId])).get(loadId) ?? [];
    expect(papers.map((paper) => paper.kind)).toEqual(['bol']);
  });

  it('takes a renewed licence that belongs to no load', async () => {
    const id = randomUUID();
    await sendPaper(driver, { id, sizeBytes: 900, pages: 1, subject: 'me', kind: 'cdl' }, new Date());

    const fact = await admin.from('driver_facts').select('load_id, payload').eq('id', id).single();
    expect(fact.data?.load_id).toBeNull();
    expect(fact.data?.payload).toMatchObject({ subject: 'me', documentKind: 'cdl' });
  });

  it('refuses a paper for a colleague’s load', async () => {
    const { loadId } = await aLoad('WEB-6', carrier.fleet.colleagueDriverId);

    await expect(
      sendPaper(
        driver,
        { id: randomUUID(), sizeBytes: 10, pages: 1, subject: 'load', loadId, stopId: null, kind: 'bol' },
        new Date(),
      ),
    ).rejects.toThrow('not yours');
  });
});
