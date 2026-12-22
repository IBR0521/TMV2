import { beforeAll, describe, expect, it } from 'vitest';
import { holdsFor } from '@/server/services/road-ready';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * What holds a truck, read from real rows: the schedules against the truck's
 * own odometer, and the documents against today. The words are checked in
 * tests/domain/road-ready.test.ts.
 */
const admin: Db = adminDb();
const TODAY = '2026-12-22';

let carrier: Carrier;
let overdue: string;
let expired: string;
let fine: string;

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Roadready');
  await admin.from('work_orders').delete().eq('company_id', carrier.companyId);
  await admin.from('maintenance_schedules').delete().eq('company_id', carrier.companyId);
  await admin.from('compliance_documents').delete().eq('company_id', carrier.companyId);

  const { data: trucks } = await admin
    .from('trucks')
    .insert([
      { company_id: carrier.companyId, unit_number: '131', odometer_miles: 155_800 },
      { company_id: carrier.companyId, unit_number: '140', odometer_miles: 90_000 },
      { company_id: carrier.companyId, unit_number: '150', odometer_miles: 60_000 },
    ])
    .select('id, unit_number');
  const id = (unit: string) => trucks!.find((row) => row.unit_number === unit)!.id;
  overdue = id('131');
  expired = id('140');
  fine = id('150');

  await admin.from('maintenance_schedules').insert([
    // A year on, and 6 days past it.
    {
      company_id: carrier.companyId,
      truck_id: overdue,
      task: 'DOT annual inspection',
      interval_days: 365,
      last_done_on: '2025-12-16',
    },
    // Due soon on miles: planning, not a hold.
    {
      company_id: carrier.companyId,
      truck_id: fine,
      task: 'Oil change',
      interval_miles: 25_000,
      last_done_odometer: 35_400,
      last_done_on: '2026-09-01',
    },
  ]);

  await admin.from('compliance_documents').insert({
    company_id: carrier.companyId,
    truck_id: expired,
    kind: 'registration',
    expires_on: '2026-12-13',
  });
});

describe('what holds a truck', () => {
  it('holds the overdue inspection and the expired registration, and nothing else', async () => {
    const holds = await holdsFor(carrier.people.owner.db, carrier.companyId, TODAY);

    expect(holds.get(overdue)).toBe('DOT annual inspection overdue by 6 days');
    expect(holds.get(expired)).toBe('Registration expired 9 days ago');
    expect(holds.has(fine)).toBe(false);
  });

  it('reads nothing of another carrier', async () => {
    const other = await createCarrier(admin, 'Roadreadyrival');
    const holds = await holdsFor(other.people.owner.db, carrier.companyId, TODAY);
    expect(holds.size).toBe(0);
  });
});
