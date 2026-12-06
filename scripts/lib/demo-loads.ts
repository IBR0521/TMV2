/**
 * Demo loads, so the phase 3 screens can be judged with a week's work on them.
 *
 * Development only; the caller has already checked the database is local, and
 * it is idempotent — a company that already has loads is left alone.
 *
 * The figures are the ones docs/spec/approved-mockups.md uses, so the loads
 * list, the dispatch board and the mockups all tell the same story. Dates are
 * relative to the day the seed runs, so the board always has today in it.
 */
import { lastClosedWeek } from '../../src/domain/pay';
import type { Clients } from './provision';

type StopSeed = {
  facility: string;
  type: 'pickup' | 'delivery';
  /** Days from today, and the hour at the dock. */
  inDays: number;
  hour: number;
  arrivedHour?: number;
  departedHour?: number;
};

type ChargeSeed = {
  kind: 'linehaul' | 'fuel_surcharge' | 'detention' | 'lumper' | 'layover' | 'tonu' | 'other';
  amount: number;
  billCustomer?: boolean;
  payDriver?: boolean;
  description?: string;
};

type LoadSeed = {
  status: 'draft' | 'booked' | 'dispatched' | 'in_transit' | 'delivered';
  /** Paperwork already filed against it: a POD lets the load be paid. */
  documents?: Array<'pod' | 'bol' | 'rate_con'>;
  /**
   * Phase 6: put this one inside the pay period that has just closed, so the
   * Settlements screen has a real week on it however many days ago the demo
   * was seeded.
   */
  lastWeek?: boolean;
  customer: string;
  brokerRef: string;
  driver?: string;
  truck?: string;
  miles: number;
  emptyMiles?: number;
  stops: StopSeed[];
  charges: ChargeSeed[];
  notes?: string;
};

export const ALPHA_LOADS: LoadSeed[] = [
  // The week that has just closed, so Driver pay has a real Monday on it.
  // Three drivers on three different deals, and one load whose POD never
  // arrived — which is the exception the Settlements screen exists to show.
  {
    status: 'delivered',
    lastWeek: true,
    customer: 'Northline Logistics',
    brokerRef: 'NL-771903',
    driver: 'Luis Ortega',
    truck: '117',
    miles: 612,
    emptyMiles: 85,
    documents: ['rate_con', 'bol', 'pod'],
    stops: [
      { facility: 'Northline Dallas DC', type: 'pickup', inDays: -2, hour: 7, arrivedHour: 6, departedHour: 8 },
      { facility: 'Denver Retail DC', type: 'delivery', inDays: -1, hour: 14, arrivedHour: 13, departedHour: 15 },
    ],
    charges: [
      { kind: 'linehaul', amount: 2_240_00 },
      { kind: 'fuel_surcharge', amount: 183_60 },
    ],
  },
  {
    status: 'delivered',
    lastWeek: true,
    customer: 'Midwest Dry Goods',
    brokerRef: 'MDG-20117',
    driver: 'Ray Kim',
    truck: '115',
    miles: 538,
    documents: ['rate_con', 'pod'],
    stops: [
      { facility: 'Memphis Rail Yard', type: 'pickup', inDays: -3, hour: 6, arrivedHour: 5, departedHour: 7 },
      { facility: 'Atlanta Crossdock', type: 'delivery', inDays: -2, hour: 11, arrivedHour: 10, departedHour: 12 },
    ],
    charges: [
      { kind: 'linehaul', amount: 2_750_00 },
      { kind: 'fuel_surcharge', amount: 210_00 },
      { kind: 'lumper', amount: 125_00, payDriver: true, description: 'Lumper at Atlanta Crossdock, paid by Ray' },
    ],
  },
  {
    status: 'delivered',
    lastWeek: true,
    customer: 'Gulf Coast Produce',
    brokerRef: 'GCP-5512',
    driver: 'Dee Baker',
    truck: '104',
    miles: 414,
    emptyMiles: 40,
    // No POD: held out of the settlement until somebody chases it or says to
    // pay it anyway.
    documents: ['rate_con', 'bol'],
    stops: [
      { facility: 'Gulf Coast Houston Cold', type: 'pickup', inDays: -4, hour: 5, arrivedHour: 4, departedHour: 6 },
      { facility: 'Northline Dallas DC', type: 'delivery', inDays: -3, hour: 12, arrivedHour: 11, departedHour: 13 },
    ],
    charges: [{ kind: 'linehaul', amount: 1_690_00 }],
  },
  {
    status: 'in_transit',
    customer: 'Northline Logistics',
    brokerRef: 'NL-883102',
    driver: 'Luis Ortega',
    truck: '117',
    miles: 790,
    emptyMiles: 42,
    stops: [
      { facility: 'Northline Dallas DC', type: 'pickup', inDays: -2, hour: 8, arrivedHour: 7, departedHour: 9 },
      { facility: 'Atlanta Crossdock', type: 'delivery', inDays: 0, hour: 14 },
    ],
    charges: [
      { kind: 'linehaul', amount: 2_520_00 },
      { kind: 'fuel_surcharge', amount: 192_00 },
    ],
  },
  {
    status: 'in_transit',
    customer: 'Gulf Coast Produce',
    brokerRef: 'GCP-5512',
    driver: 'Dee Baker',
    truck: '104',
    miles: 243,
    stops: [
      { facility: 'Gulf Coast Houston Cold', type: 'pickup', inDays: -1, hour: 6, arrivedHour: 5, departedHour: 8 },
      { facility: 'Memphis Rail Yard', type: 'delivery', inDays: 0, hour: 16 },
    ],
    charges: [
      { kind: 'linehaul', amount: 880_00 },
      { kind: 'detention', amount: 70_00, description: '2 hours over free time at pickup' },
    ],
    notes: 'Reefer at 34F. Driver reported 45 minutes late out of Houston.',
  },
  {
    status: 'dispatched',
    customer: 'Midwest Dry Goods',
    brokerRef: 'HFF-7781',
    driver: 'Ray Kim',
    truck: '115',
    miles: 239,
    stops: [
      { facility: 'Gulf Coast Houston Cold', type: 'pickup', inDays: 0, hour: 9 },
      { facility: 'Northline Dallas DC', type: 'delivery', inDays: 0, hour: 18 },
    ],
    charges: [{ kind: 'linehaul', amount: 880_00 }],
  },
  {
    status: 'booked',
    customer: 'Northline Logistics',
    brokerRef: 'NL-883140',
    miles: 532,
    stops: [
      { facility: 'Memphis Rail Yard', type: 'pickup', inDays: 1, hour: 8 },
      { facility: 'Atlanta Crossdock', type: 'delivery', inDays: 2, hour: 10 },
    ],
    charges: [
      { kind: 'linehaul', amount: 1_800_00 },
      { kind: 'fuel_surcharge', amount: 175_00 },
    ],
  },
  {
    status: 'booked',
    customer: 'Prime Shippers',
    brokerRef: 'RMR-0094',
    miles: 794,
    stops: [
      { facility: 'Northline Dallas DC', type: 'pickup', inDays: 2, hour: 6 },
      { facility: 'Denver Retail DC', type: 'delivery', inDays: 3, hour: 12 },
    ],
    charges: [{ kind: 'linehaul', amount: 2_310_00 }],
  },
  {
    status: 'delivered',
    customer: 'Prime Shippers',
    brokerRef: 'PS-4401',
    driver: 'Luis Ortega',
    truck: '117',
    miles: 476,
    stops: [
      { facility: 'Memphis Rail Yard', type: 'pickup', inDays: -5, hour: 7, arrivedHour: 6, departedHour: 8 },
      { facility: 'Atlanta Crossdock', type: 'delivery', inDays: -3, hour: 15, arrivedHour: 14, departedHour: 16 },
    ],
    charges: [
      { kind: 'linehaul', amount: 2_900_00 },
      { kind: 'lumper', amount: 220_00, payDriver: true, description: 'Paid at the dock, reimbursed' },
    ],
  },
  {
    status: 'delivered',
    customer: 'Gulf Coast Produce',
    brokerRef: 'GCP-5498',
    driver: 'Dee Baker',
    truck: '104',
    miles: 383,
    stops: [
      { facility: 'Gulf Coast Houston Cold', type: 'pickup', inDays: -6, hour: 5, arrivedHour: 4, departedHour: 6 },
      { facility: 'Northline Dallas DC', type: 'delivery', inDays: -5, hour: 13, arrivedHour: 12, departedHour: 13 },
    ],
    charges: [{ kind: 'linehaul', amount: 1_420_00 }],
  },
  {
    status: 'draft',
    customer: 'Delta River Foods',
    brokerRef: 'DRF-3310',
    miles: 348,
    stops: [
      { facility: 'Gulf Coast Houston Cold', type: 'pickup', inDays: 3, hour: 13 },
    ],
    charges: [{ kind: 'linehaul', amount: 1_640_00 }],
    notes: 'Rate con came in this morning. Delivery dock still to confirm.',
  },
];

/**
 * The hour in the seed is the hour at the dock, not in UTC.
 *
 * Every demo facility is Central, so six hours are added to get the instant.
 * Crude — it ignores daylight saving — but this is demo data, and a pickup
 * that reads "02:00" on screen because the seed meant 08:00 Central is worse
 * than crude.
 */
const CENTRAL_OFFSET_HOURS = 6;

const lastStop = (seed: LoadSeed): StopSeed => seed.stops[seed.stops.length - 1] as StopSeed;

/**
 * How many days to move a "last week" load back by.
 *
 * The pay period that has just closed depends on what day the demo is seeded,
 * so a seed that says "two days ago" would land anywhere. These are placed
 * against the middle of that week instead, and the Settlements screen has a
 * real week on it whichever day somebody runs the seed.
 */
function shiftOf(seed: LoadSeed): number {
  if (seed.lastWeek !== true) return 0;

  const today = new Date().toISOString().slice(0, 10);
  const { periodStart } = lastClosedWeek(today, 0);

  const days = Math.round(
    (Date.parse(`${periodStart}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );

  // The middle of that week, so a two-day load still falls inside it.
  return days + 3;
}

function at(inDays: number, hour: number): string {
  const when = new Date();
  when.setUTCDate(when.getUTCDate() + inDays);
  when.setUTCHours(hour + CENTRAL_OFFSET_HOURS, 0, 0, 0);
  return when.toISOString();
}

export async function seedLoads(
  c: Clients,
  companyId: string,
  seeds: LoadSeed[],
): Promise<{ added: number }> {
  const existing = await c.admin
    .from('loads')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId);

  if (existing.error) throw new Error(`loads: ${existing.error.message}`);
  if ((existing.count ?? 0) > 0) return { added: 0 };

  // audit_log refuses an entry attributed to a user without naming one
  // (phase 1's audit_log_user_has_actor). The owner is who would have done
  // this work, so the history is attributed to them.
  const owner = await c.admin
    .from('memberships')
    .select('user_id')
    .eq('company_id', companyId)
    .eq('role', 'owner')
    .limit(1)
    .single();
  if (owner.error) throw new Error(`owner: ${owner.error.message}`);

  const [customers, drivers, trucks, facilities, sequence] = await Promise.all([
    c.admin.from('customers').select('id, name').eq('company_id', companyId),
    c.admin.from('drivers').select('id, name').eq('company_id', companyId),
    c.admin.from('trucks').select('id, unit_number').eq('company_id', companyId),
    c.admin.from('facilities').select('id, name').eq('company_id', companyId),
    c.admin
      .from('number_sequences')
      .select('next_value')
      .eq('company_id', companyId)
      .eq('name', 'load')
      .single(),
  ]);

  for (const result of [customers, drivers, trucks, facilities, sequence]) {
    if (result.error) throw new Error(`loads lookup: ${result.error.message}`);
  }

  const customerId = new Map((customers.data ?? []).map((row) => [row.name, row.id] as const));
  const driverId = new Map((drivers.data ?? []).map((row) => [row.name, row.id] as const));
  const truckId = new Map((trucks.data ?? []).map((row) => [row.unit_number, row.id] as const));
  const facilityId = new Map((facilities.data ?? []).map((row) => [row.name, row.id] as const));

  let next = sequence.data?.next_value ?? 1000;
  let added = 0;

  for (const seed of seeds) {
    const assigned = seed.driver !== undefined && seed.truck !== undefined;

    const load = await c.admin
      .from('loads')
      .insert({
        company_id: companyId,
        load_number: String(next),
        status: seed.status,
        source: 'manual',
        customer_id: customerId.get(seed.customer) ?? null,
        broker_ref: seed.brokerRef,
        driver_id: assigned ? driverId.get(seed.driver ?? '') ?? null : null,
        truck_id: assigned ? truckId.get(seed.truck ?? '') ?? null : null,
        total_miles: seed.miles,
        empty_miles: seed.emptyMiles ?? null,
        notes: seed.notes ?? null,
        // The state machine stamps these when a load moves (src/domain/load.ts).
        // A load inserted straight into the database has none, and phase 6
        // pays drivers by the day a load was delivered.
        delivered_at:
          seed.status === 'delivered'
            ? at(shiftOf(seed) + lastStop(seed).inDays, lastStop(seed).hour + 1)
            : null,
      })
      .select('id')
      .single();

    if (load.error) throw new Error(`load ${next}: ${load.error.message}`);

    const stops = await c.admin.from('load_stops').insert(
      seed.stops.map((stop, index) => ({
        company_id: companyId,
        load_id: load.data.id,
        seq: index + 1,
        type: stop.type,
        facility_id: facilityId.get(stop.facility) ?? null,
        appt_start: at(shiftOf(seed) + stop.inDays, stop.hour),
        appt_end: at(shiftOf(seed) + stop.inDays, stop.hour + 2),
        arrived_at:
          stop.arrivedHour === undefined
            ? null
            : at(shiftOf(seed) + stop.inDays, stop.arrivedHour),
        departed_at:
          stop.departedHour === undefined
            ? null
            : at(shiftOf(seed) + stop.inDays, stop.departedHour),
      })),
    );
    if (stops.error) throw new Error(`stops for ${next}: ${stops.error.message}`);

    const charges = await c.admin.from('load_charges').insert(
      seed.charges.map((charge) => ({
        company_id: companyId,
        load_id: load.data.id,
        kind: charge.kind,
        description: charge.description ?? null,
        amount_cents: charge.amount,
        bill_customer: charge.billCustomer ?? true,
        pay_driver: charge.payDriver ?? false,
      })),
    );
    if (charges.error) throw new Error(`charges for ${next}: ${charges.error.message}`);

    // The timeline reads the audit log, and a load inserted straight into the
    // database has none. These are the entries the services would have
    // written had somebody done it through the screens.
    const story: { action: string; inDays: number; hour: number }[] = [
      { action: 'load.created', inDays: seed.stops[0]!.inDays - 1, hour: 16 },
      { action: 'load.booked', inDays: seed.stops[0]!.inDays - 1, hour: 16 },
    ];
    if (assigned) story.push({ action: 'load.assigned', inDays: seed.stops[0]!.inDays - 1, hour: 17 });
    if (seed.status === 'dispatched' || seed.status === 'in_transit' || seed.status === 'delivered') {
      story.push({ action: 'load.dispatched', inDays: seed.stops[0]!.inDays - 1, hour: 17 });
    }
    if (seed.status === 'in_transit' || seed.status === 'delivered') {
      story.push({ action: 'load.in_transit', inDays: seed.stops[0]!.inDays, hour: 9 });
    }
    if (seed.status === 'delivered') {
      const last = seed.stops[seed.stops.length - 1]!;
      story.push({ action: 'load.delivered', inDays: last.inDays, hour: last.hour + 1 });
    }

    // Paperwork already on the load. A file row first, because a document
    // points at one — nothing is in storage, and nothing reads these.
    for (const kind of seed.documents ?? []) {
      const file = await c.admin
        .from('files')
        .insert({
          company_id: companyId,
          storage_path: `${companyId}/demo/${next}-${kind}.pdf`,
          mime: 'application/pdf',
          size_bytes: 24_000,
        })
        .select('id')
        .single();

      if (file.error) throw new Error(`file for ${next}: ${file.error.message}`);

      const document = await c.admin.from('documents').insert({
        company_id: companyId,
        file_id: file.data.id,
        kind,
        load_id: load.data.id,
        extraction_status: 'confirmed',
        created_at: at(shiftOf(seed) + lastStop(seed).inDays, lastStop(seed).hour + 1),
      });

      if (document.error) throw new Error(`document for ${next}: ${document.error.message}`);
    }

    const history = await c.admin.from('audit_log').insert(
      story.map((entry) => ({
        company_id: companyId,
        actor_type: 'user' as const,
        actor_id: owner.data.user_id,
        action: entry.action,
        subject_type: 'load',
        subject_id: load.data.id,
        created_at: at(shiftOf(seed) + entry.inDays, entry.hour),
      })),
    );
    if (history.error) throw new Error(`history for ${next}: ${history.error.message}`);

    next += 1;
    added += 1;
  }

  const bumped = await c.admin
    .from('number_sequences')
    .update({ next_value: next })
    .eq('company_id', companyId)
    .eq('name', 'load');
  if (bumped.error) throw new Error(`load numbering: ${bumped.error.message}`);

  return { added };
}
