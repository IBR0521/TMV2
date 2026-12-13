/**
 * One carrier with a real history behind it: ten weeks of loads, the
 * paperwork that went with them, the invoices they turned into, the money
 * that came back, the weeks of pay that went out, and what it all cost.
 *
 * The point is to see the whole platform at once. Every other demo in this
 * folder shows a screen; this shows a business — which is the only way to
 * tell whether the screens add up to one.
 *
 * Development only, and idempotent: a carrier that already has loads is left
 * alone. Figures are worked out by the same domain functions the app uses
 * (src/domain/pay.ts for a settlement, the charges for an invoice), so
 * nothing here can quietly disagree with what the product would have
 * produced.
 */
import { buildDraft, type PaidLoad, type PayProfile } from '../../src/domain/pay';
import { quarterOf, quarterRange } from '../../src/domain/ifta';
import { instantFromWallClock } from '../../src/domain/time';
import { paperFor } from './demo-paperwork';
import type { Clients } from './provision';

/**
 * The same demo every time.
 *
 * A seeded generator rather than Math.random: a screen being looked at should
 * not change under somebody between two runs of the seed, and a figure in a
 * bug report should still be there tomorrow.
 */
function numbers(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    // xorshift32, which is plenty for arranging demo freight.
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 100_000) / 100_000;
  };
}

const pick = <T>(next: () => number, from: readonly T[]): T =>
  from[Math.floor(next() * from.length)] as T;

const between = (next: () => number, low: number, high: number): number =>
  Math.round(low + next() * (high - low));

/** Midnight that many days ago, in UTC. */
function daysAgo(days: number, hour = 12): Date {
  const when = new Date();
  when.setUTCDate(when.getUTCDate() - days);
  when.setUTCHours(hour, 0, 0, 0);
  return when;
}

const day = (date: Date): string => date.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// The fleet
// ---------------------------------------------------------------------------
const DRIVERS = [
  { name: 'Marcus Hill', phone: '9015550191', type: 'company' as const, home: 'Memphis, TN', rate: 62 },
  { name: 'Dee Baker', phone: '2145550118', type: 'company' as const, home: 'Houston, TX', rate: 60 },
  { name: 'Luis Ortega', phone: '2145550142', type: 'company' as const, home: 'Laredo, TX', rate: 64 },
  { name: 'Ana Reyes', phone: '9185550177', type: 'company' as const, home: 'Tulsa, OK', rate: 58 },
  { name: 'Tom Walsh', phone: '5045550134', type: 'company' as const, home: 'New Orleans, LA', rate: 61 },
  { name: 'Grace Okafor', phone: '4045550155', type: 'company' as const, home: 'Atlanta, GA', rate: 63 },
  { name: 'Ray Kim', phone: '2145550163', type: 'owner_operator' as const, home: 'Dallas, TX', percent: 2_800 },
  { name: 'Sal Moreno', phone: '6155550128', type: 'owner_operator' as const, home: 'Nashville, TN', percent: 2_700 },
];

/** The first load that has not been delivered: see the driver seat below. */
const FIRST_ON_THE_ROAD = 66;

const TRUCKS = [
  { unit: '101', vin: '1FUJGBDV8CLBA1011', plate: 'TN 8R41101', odometer: 412_300 },
  { unit: '104', vin: '1FUJGBDV8CLBA1041', plate: 'TN 8R41104', odometer: 512_400 },
  { unit: '109', vin: '1XKYDP9X7MJ432109', plate: 'TX 4R18109', odometer: 288_100 },
  { unit: '112', vin: '1XKYDP9X7MJ432112', plate: 'TX 4R18112', odometer: 341_900 },
  { unit: '117', vin: '1FUJGLDR4LLKT2117', plate: 'TN 8R41117', odometer: 196_500 },
  { unit: '122', vin: '1FUJGLDR4LLKT2122', plate: 'LA 2M90122', odometer: 604_200 },
  { unit: '131', vin: '3AKJHHDR9LSLL3131', plate: 'GA 7K55131', odometer: 155_800 },
  { unit: '208', vin: '3AKJHHDR9LSLL3208', plate: 'TN 8R41208', odometer: 88_400 },
];

const TRAILERS = [
  { unit: 'R410', type: 'reefer' as const },
  { unit: 'R415', type: 'reefer' as const },
  { unit: 'V520', type: 'dry_van' as const },
  { unit: 'V524', type: 'dry_van' as const },
  { unit: 'F630', type: 'flatbed' as const },
];

const CUSTOMERS = [
  { name: 'Northline Logistics', type: 'broker' as const, mc: '883102', email: 'ap@northline.test', terms: 30 },
  { name: 'Midwest Dry Goods', type: 'broker' as const, mc: '220188', email: 'ap@midwestdry.test', terms: 45 },
  { name: 'Prime Shippers', type: 'broker' as const, mc: '440139', email: 'billing@primeship.test', terms: null },
  { name: 'Gulf Coast Produce', type: 'shipper' as const, mc: null, email: 'invoices@gulfcoast.test', terms: 15 },
  { name: 'Delta River Foods', type: 'shipper' as const, mc: null, email: 'ap@deltariver.test', terms: 21 },
  { name: 'Redstone Brokerage', type: 'broker' as const, mc: '771905', email: 'pay@redstone.test', terms: 30 },
  { name: 'Allied Paper Mills', type: 'shipper' as const, mc: null, email: 'ap@alliedpaper.test', terms: 30 },
  { name: 'Sunbelt Freight Co', type: 'broker' as const, mc: '662044', email: 'ap@sunbeltfc.test', terms: 60 },
];

/**
 * The docks, each in the zone it is actually in.
 *
 * The zone used to be left to the column default, which is America/Chicago —
 * so the Atlanta dock claimed to be on Central time and the Denver one too.
 * Nine of these ten being Central is what made it look right. It mattered
 * because a carrier that never crosses a zone boundary cannot show what
 * crossing one looks like, and crossing one is the ordinary day of a US
 * carrier: this seed exists so the owner can see the real thing.
 */
const FACILITIES = [
  { name: 'Northline Dallas DC', address: '4200 Mountain Creek Parkway, Dallas, TX 75236', free: 120, tz: 'America/Chicago' },
  { name: 'Memphis Rail Yard', address: '4100 Lamar Avenue, Memphis, TN 38118', free: 60, tz: 'America/Chicago' },
  { name: 'Atlanta Crossdock', address: '3400 Bolton Road, Atlanta, GA 30331', free: 120, tz: 'America/New_York' },
  { name: 'Gulf Coast Houston Cold', address: '8800 Clinton Drive, Houston, TX 77029', free: 180, tz: 'America/Chicago' },
  { name: 'Denver Retail DC', address: '5600 East 56th Avenue, Denver, CO 80216', free: 90, tz: 'America/Denver' },
  { name: 'Tulsa Paper Mill', address: '2100 North Mingo Road, Tulsa, OK 74116', free: 120, tz: 'America/Chicago' },
  { name: 'Nashville Grocery DC', address: '1300 Massman Drive, Nashville, TN 37217', free: 90, tz: 'America/Chicago' },
  { name: 'New Orleans Port Dock', address: '3600 Tchoupitoulas Street, New Orleans, LA 70115', free: 120, tz: 'America/Chicago' },
  { name: 'Birmingham Steel Yard', address: '1500 Pinson Valley Parkway, Birmingham, AL 35217', free: 60, tz: 'America/Chicago' },
  { name: 'Oklahoma City Crossdock', address: '7000 South Portland Avenue, Oklahoma City, OK 73159', free: 90, tz: 'America/Chicago' },
];

/** Where each dock is, roughly, for the state a load's miles fall in. */
const STATE_OF: Record<string, string> = {
  'Northline Dallas DC': 'TX',
  'Memphis Rail Yard': 'TN',
  'Atlanta Crossdock': 'GA',
  'Gulf Coast Houston Cold': 'TX',
  'Denver Retail DC': 'CO',
  'Tulsa Paper Mill': 'OK',
  'Nashville Grocery DC': 'TN',
  'New Orleans Port Dock': 'LA',
  'Birmingham Steel Yard': 'AL',
  'Oklahoma City Crossdock': 'OK',
};

export type Built = {
  loads: number;
  invoices: number;
  settlements: number;
  purchases: number;
  shop: number;
  documents: number;
};

export async function seedFullCarrier(c: Clients, companyId: string): Promise<Built | null> {
  const already = await c.admin
    .from('loads')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId);

  if (already.error) throw new Error(`loads: ${already.error.message}`);
  if ((already.count ?? 0) > 0) return null;

  const next = numbers(20_261_130);

  // -------------------------------------------------------------------------
  // The fleet, the customers and the docks
  // -------------------------------------------------------------------------
  const drivers = await c.admin
    .from('drivers')
    .insert(
      DRIVERS.map((driver) => ({
        company_id: companyId,
        name: driver.name,
        phone: driver.phone,
        type: driver.type,
        home_location: driver.home,
      })),
    )
    .select('id, name');
  if (drivers.error) throw new Error(`drivers: ${drivers.error.message}`);

  const driverId = new Map(drivers.data.map((row) => [row.name, row.id] as const));

  // The driver login has to point at a driver row, or the phone app has
  // nobody to show and sends them back to sign in. scripts/seed.ts gives
  // driver@redline.test this person's name; this is what joins the two.
  await linkTheDriverLogin(c, companyId, driverId);

  const trucks = await c.admin
    .from('trucks')
    .insert(
      TRUCKS.map((truck, index) => ({
        company_id: companyId,
        unit_number: truck.unit,
        vin: truck.vin,
        plate: truck.plate,
        odometer_miles: truck.odometer,
        // The two owner-operators bring their own.
        owner_driver_id:
          index === 6
            ? (driverId.get('Ray Kim') ?? null)
            : index === 7
              ? (driverId.get('Sal Moreno') ?? null)
              : null,
      })),
    )
    .select('id, unit_number');
  if (trucks.error) throw new Error(`trucks: ${trucks.error.message}`);

  const truckId = new Map(trucks.data.map((row) => [row.unit_number, row.id] as const));

  const trailers = await c.admin
    .from('trailers')
    .insert(
      TRAILERS.map((trailer) => ({
        company_id: companyId,
        unit_number: trailer.unit,
        type: trailer.type,
      })),
    )
    .select('id, unit_number');
  if (trailers.error) throw new Error(`trailers: ${trailers.error.message}`);

  const trailerId = new Map(trailers.data.map((row) => [row.unit_number, row.id] as const));

  const customers = await c.admin
    .from('customers')
    .insert(
      CUSTOMERS.map((customer) => ({
        company_id: companyId,
        name: customer.name,
        type: customer.type,
        mc_number: customer.mc,
        billing_email: customer.email,
        payment_terms_days: customer.terms,
      })),
    )
    .select('id, name');
  if (customers.error) throw new Error(`customers: ${customers.error.message}`);

  const customerId = new Map(customers.data.map((row) => [row.name, row.id] as const));

  const facilities = await c.admin
    .from('facilities')
    .insert(
      FACILITIES.map((facility) => ({
        company_id: companyId,
        name: facility.name,
        address: facility.address,
        detention_free_minutes: facility.free,
        timezone: facility.tz,
      })),
    )
    .select('id, name');
  if (facilities.error) throw new Error(`facilities: ${facilities.error.message}`);

  const facilityId = new Map(facilities.data.map((row) => [row.name, row.id] as const));
  /** A stop is in its dock's zone, not the office's (CLAUDE.md, rule 2). */
  const facilityZone = new Map(FACILITIES.map((facility) => [facility.name, facility.tz] as const));

  // -------------------------------------------------------------------------
  // How everybody is paid
  // -------------------------------------------------------------------------
  const profiles = await c.admin.from('pay_profiles').insert(
    DRIVERS.map((driver) => ({
      company_id: companyId,
      driver_id: driverId.get(driver.name)!,
      basis: driver.percent === undefined ? ('per_mile' as const) : ('percent' as const),
      rate_cents: driver.rate ?? 0,
      percent_bp: driver.percent ?? 0,
      effective_from: day(daysAgo(400)),
    })),
  );
  if (profiles.error) throw new Error(`pay profiles: ${profiles.error.message}`);

  const deductions = await c.admin.from('recurring_deductions').insert([
    ...DRIVERS.map((driver) => ({
      company_id: companyId,
      driver_id: driverId.get(driver.name)!,
      kind: 'insurance' as const,
      description: 'Occupational accident',
      amount_cents: 4_500,
      frequency: 'weekly' as const,
      starts_on: day(daysAgo(400)),
    })),
    {
      company_id: companyId,
      driver_id: driverId.get('Ray Kim')!,
      kind: 'escrow' as const,
      description: 'Maintenance escrow',
      amount_cents: 10_000,
      frequency: 'weekly' as const,
      starts_on: day(daysAgo(400)),
    },
    {
      company_id: companyId,
      driver_id: driverId.get('Sal Moreno')!,
      kind: 'lease' as const,
      description: 'Trailer lease',
      amount_cents: 65_000,
      frequency: 'monthly' as const,
      starts_on: day(daysAgo(400)),
    },
  ]);
  if (deductions.error) throw new Error(`deductions: ${deductions.error.message}`);

  // -------------------------------------------------------------------------
  // Ten weeks of freight
  // -------------------------------------------------------------------------
  const sequence = await c.admin
    .from('number_sequences')
    .select('next_value')
    .eq('company_id', companyId)
    .eq('name', 'load')
    .single();

  let loadNumber = sequence.data?.next_value ?? 1_000;

  type MadeLoad = {
    id: string;
    number: string;
    driver: string;
    truck: string;
    deliveredOn: string | null;
    status: string;
    linehaul: number;
    other: number;
    reimbursed: number;
    miles: number;
    empty: number;
    customer: string;
    fromState: string;
    toState: string;
  };

  const made: MadeLoad[] = [];

  // Seventy runs over ten weeks, four or five a week per truck in rotation,
  // and a handful still out on the road or waiting to go.
  for (let index = 0; index < 72; index += 1) {
    // Ten weeks, ending a few days ago rather than a fortnight ago: the
    // Monday digest covers the week that just closed, and a demo whose last
    // delivery was three weeks back has nothing to say in it.
    const back = 70 - Math.round(index * 1.02);

    // The first load still out goes to the driver the demo's phone login
    // signs in as, so the driver app opens on a real run rather than on
    // "Nothing assigned to you". Everyone else takes their turn.
    const seat = index === FIRST_ON_THE_ROAD ? 0 : index % DRIVERS.length;
    const driver = DRIVERS[seat]!;
    const truck = TRUCKS[seat % TRUCKS.length]!;
    const customer = pick(next, CUSTOMERS);

    const fromDock = pick(next, FACILITIES);
    let toDock = pick(next, FACILITIES);
    while (toDock.name === fromDock.name) toDock = pick(next, FACILITIES);

    const miles = between(next, 280, 1_150);
    const empty = between(next, 15, 120);
    const perMile = 2.15 + next() * 1.25;
    const linehaul = Math.round(miles * perMile) * 100;
    const fuelSurcharge = Math.round(linehaul * 0.075);

    // Most are done; the last handful are the week ahead, so every screen
    // has something on it — including the ones that only show work that has
    // not happened yet.
    const status =
      index >= 70
        ? 'draft'
        : index >= 68
          ? 'booked'
          : index >= FIRST_ON_THE_ROAD
            ? 'dispatched'
            : back >= 2
              ? 'delivered'
              : 'in_transit';

    const deliveredAt = status === 'delivered' ? daysAgo(back, 15) : null;

    // A load that has not been delivered is going somewhere, so its
    // appointments are ahead of now rather than behind. A demo fleet that
    // all shows as running late teaches somebody to ignore the warning.
    const aheadBy: Record<string, [number, number]> = {
      in_transit: [1, -1],
      dispatched: [-1, -2],
      booked: [-2, -3],
      draft: [-4, -5],
    };

    const [pickDays, dropDays] = aheadBy[status] ?? [back + 1, back];

    /**
     * Eight in the morning at the dock, not eight in the morning UTC.
     *
     * This used to be daysAgo(days, 8), which sets 08:00 UTC — so every
     * appointment in the demo was really 03:00 in Memphis, and the screens
     * dutifully showed a fleet collecting freight in the middle of the night.
     * The seed had the same bug the app had, which is why neither showed it
     * up: src/domain/time.ts exists for exactly this, and now the seed uses
     * it, the same way a dispatcher's form does.
     */
    const atTheDock = (days: number, wallHour: string, zone: string): Date => {
      const date = daysAgo(days).toISOString().slice(0, 10);
      const instant = instantFromWallClock(`${date}T${wallHour}`, zone);
      // instantFromWallClock only returns null for a malformed time, and these
      // are literals; the fallback keeps the type honest rather than guarding
      // against anything that can happen.
      return new Date(instant ?? daysAgo(days, 13).toISOString());
    };

    const fromZone = facilityZone.get(fromDock.name) ?? 'America/Chicago';
    const toZone = facilityZone.get(toDock.name) ?? 'America/Chicago';

    const pickedUpAt =
      status === 'delivered' ? atTheDock(back + 1, '08:00', fromZone) : atTheDock(pickDays, '08:00', fromZone);
    const dropOff =
      status === 'delivered' ? atTheDock(back, '14:00', toZone) : atTheDock(dropDays, '14:00', toZone);

    const assigned = status !== 'draft' && status !== 'booked';

    const load = await c.admin
      .from('loads')
      .insert({
        company_id: companyId,
        load_number: String(loadNumber),
        status,
        source: 'manual',
        customer_id: customerId.get(customer.name) ?? null,
        broker_ref: `${customer.name.slice(0, 2).toUpperCase()}-${between(next, 10_000, 99_999)}`,
        driver_id: assigned ? (driverId.get(driver.name) ?? null) : null,
        truck_id: assigned ? (truckId.get(truck.unit) ?? null) : null,
        total_miles: miles,
        empty_miles: empty,
        delivered_at: deliveredAt?.toISOString() ?? null,
        dispatched_at: assigned ? daysAgo(back + 2, 17).toISOString() : null,
      })
      .select('id')
      .single();

    if (load.error) throw new Error(`load ${loadNumber}: ${load.error.message}`);

    const stops = await c.admin.from('load_stops').insert([
      {
        company_id: companyId,
        load_id: load.data.id,
        seq: 1,
        type: 'pickup' as const,
        facility_id: facilityId.get(fromDock.name) ?? null,
        timezone: fromZone,
        appt_start: pickedUpAt.toISOString(),
        appt_end: new Date(pickedUpAt.getTime() + 2 * 3_600_000).toISOString(),
        arrived_at:
          status === 'draft' || status === 'booked' || status === 'dispatched'
            ? null
            : new Date(pickedUpAt.getTime() - 3_600_000).toISOString(),
        departed_at:
          status === 'draft' || status === 'booked' || status === 'dispatched'
            ? null
            : new Date(pickedUpAt.getTime() + 3_600_000).toISOString(),
      },
      {
        company_id: companyId,
        load_id: load.data.id,
        seq: 2,
        type: 'delivery' as const,
        facility_id: facilityId.get(toDock.name) ?? null,
        timezone: toZone,
        appt_start: dropOff.toISOString(),
        appt_end: new Date(dropOff.getTime() + 2 * 3_600_000).toISOString(),
        arrived_at: status === 'delivered' ? daysAgo(back, 13).toISOString() : null,
        departed_at: status === 'delivered' ? daysAgo(back, 15).toISOString() : null,
      },
    ]);
    if (stops.error) throw new Error(`stops ${loadNumber}: ${stops.error.message}`);

    // The charges. Most loads are a rate and fuel; some sat at a dock, and a
    // few had a lumper the driver paid in cash.
    const detention = status === 'delivered' && next() < 0.18 ? 12_500 : 0;
    const lumper = status === 'delivered' && next() < 0.14 ? between(next, 90, 175) * 100 : 0;

    const charges = await c.admin.from('load_charges').insert([
      {
        company_id: companyId,
        load_id: load.data.id,
        kind: 'linehaul' as const,
        amount_cents: linehaul,
        bill_customer: true,
        pay_driver: false,
      },
      {
        company_id: companyId,
        load_id: load.data.id,
        kind: 'fuel_surcharge' as const,
        amount_cents: fuelSurcharge,
        bill_customer: true,
        pay_driver: false,
      },
      ...(detention === 0
        ? []
        : [
            {
              company_id: companyId,
              load_id: load.data.id,
              kind: 'detention' as const,
              description: `2 h 30 min over free time at ${toDock.name}`,
              amount_cents: detention,
              bill_customer: true,
              pay_driver: false,
            },
          ]),
      ...(lumper === 0
        ? []
        : [
            {
              company_id: companyId,
              load_id: load.data.id,
              kind: 'lumper' as const,
              description: `Lumper at ${toDock.name}, paid by ${driver.name}`,
              amount_cents: lumper,
              bill_customer: true,
              pay_driver: true,
            },
          ]),
    ]);
    if (charges.error) throw new Error(`charges ${loadNumber}: ${charges.error.message}`);

    made.push({
      id: load.data.id,
      number: String(loadNumber),
      driver: driver.name,
      truck: truck.unit,
      deliveredOn: deliveredAt === null ? null : day(deliveredAt),
      status,
      linehaul,
      other: fuelSurcharge + detention,
      reimbursed: lumper,
      miles,
      empty,
      customer: customer.name,
      fromState: STATE_OF[fromDock.name] ?? 'TN',
      toState: STATE_OF[toDock.name] ?? 'TN',
    });

    loadNumber += 1;
  }

  await c.admin
    .from('number_sequences')
    .update({ next_value: loadNumber })
    .eq('company_id', companyId)
    .eq('name', 'load');

  await filePaperwork(c, companyId, driverId, truckId);
  const documents = await scanTheLoadPaperwork(c, companyId, made);

  const invoices = await billEverything(c, companyId, made);
  await putCardsOnToday(c, companyId, made, driverId);

  return {
    loads: made.length,
    invoices,
    settlements: await payEverybody(c, companyId, made, driverId),
    purchases: await spendMoney(c, companyId, made, truckId, driverId, next),
    shop: await bookTheShop(c, companyId, truckId, trailerId),
    documents,
  };
}

// ---------------------------------------------------------------------------
// The money that came in
// ---------------------------------------------------------------------------
type MadeLoad = {
  id: string;
  number: string;
  driver: string;
  truck: string;
  deliveredOn: string | null;
  status: string;
  linehaul: number;
  other: number;
  reimbursed: number;
  miles: number;
  empty: number;
  customer: string;
  fromState: string;
  toState: string;
};

/**
 * An invoice for every delivered load, and the cheques that paid most of
 * them: the oldest paid, the middle sent and waiting, two of them overdue,
 * the newest still drafts.
 */
async function billEverything(
  c: Clients,
  companyId: string,
  loads: MadeLoad[],
): Promise<number> {
  const delivered = loads.filter((load) => load.deliveredOn !== null);
  if (delivered.length === 0) return 0;

  const sequence = await c.admin
    .from('number_sequences')
    .select('next_value, prefix')
    .eq('company_id', companyId)
    .eq('name', 'invoice')
    .single();

  let number = sequence.data?.next_value ?? 1_000;
  const prefix = sequence.data?.prefix ?? '';

  const { data: customers } = await c.admin
    .from('customers')
    .select('id, name, payment_terms_days')
    .eq('company_id', companyId);

  const byName = new Map((customers ?? []).map((row) => [row.name, row] as const));

  let made = 0;

  for (const [index, load] of delivered.entries()) {
    const customer = byName.get(load.customer);
    const issued = new Date(`${load.deliveredOn}T00:00:00Z`);
    issued.setUTCDate(issued.getUTCDate() + 1);

    const terms = customer?.payment_terms_days ?? 30;
    const due = new Date(issued);
    due.setUTCDate(due.getUTCDate() + terms);

    const total = load.linehaul + load.other + load.reimbursed;
    const age = Math.round((Date.now() - issued.getTime()) / 86_400_000);

    // The newest three are still drafts somebody has not sent.
    const isDraft = index >= delivered.length - 3;
    const paid = !isDraft && age > terms + 5;
    const status = isDraft ? 'draft' : paid ? 'paid' : 'sent';

    const invoice = await c.admin
      .from('invoices')
      .insert({
        company_id: companyId,
        invoice_number: `${prefix}${number}`,
        customer_id: customer?.id ?? null,
        status,
        issued_on: day(issued),
        due_on: day(due),
        subtotal_cents: total,
        tax_cents: 0,
        total_cents: total,
        sent_at: isDraft ? null : issued.toISOString(),
        sent_to: isDraft ? null : `ap@${load.customer.split(' ')[0]?.toLowerCase()}.test`,
        sent_by: isDraft ? null : 'stand-in',
      })
      .select('id')
      .single();

    if (invoice.error) throw new Error(`invoice: ${invoice.error.message}`);

    const lines = await c.admin.from('invoice_lines').insert([
      {
        company_id: companyId,
        invoice_id: invoice.data.id,
        load_id: load.id,
        kind: 'linehaul' as const,
        description: 'Linehaul',
        amount_cents: load.linehaul,
        seq: 1,
      },
      {
        company_id: companyId,
        invoice_id: invoice.data.id,
        load_id: load.id,
        kind: 'fuel_surcharge' as const,
        description: 'Fuel surcharge',
        amount_cents: load.other,
        seq: 2,
      },
      ...(load.reimbursed === 0
        ? []
        : [
            {
              company_id: companyId,
              invoice_id: invoice.data.id,
              load_id: load.id,
              kind: 'lumper' as const,
              description: 'Lumper, paid at the dock',
              amount_cents: load.reimbursed,
              seq: 3,
            },
          ]),
    ]);
    if (lines.error) throw new Error(`invoice lines: ${lines.error.message}`);

    if (paid) {
      const received = new Date(due);
      received.setUTCDate(received.getUTCDate() - 2);

      const payment = await c.admin
        .from('payments')
        .insert({
          company_id: companyId,
          customer_id: customer?.id ?? null,
          amount_cents: total,
          received_on: day(received),
          method: 'ach' as const,
          reference: `ACH-${number}`,
        })
        .select('id')
        .single();

      if (payment.error) throw new Error(`payment: ${payment.error.message}`);

      const allocation = await c.admin.from('payment_allocations').insert({
        company_id: companyId,
        payment_id: payment.data.id,
        invoice_id: invoice.data.id,
        amount_cents: total,
      });
      if (allocation.error) throw new Error(`allocation: ${allocation.error.message}`);
    }

    number += 1;
    made += 1;
  }

  await c.admin
    .from('number_sequences')
    .update({ next_value: number })
    .eq('company_id', companyId)
    .eq('name', 'invoice');

  return made;
}

// ---------------------------------------------------------------------------
// The money that went out
// ---------------------------------------------------------------------------
/**
 * Eight weeks of settled pay, worked out by the same domain function the
 * weekly job uses — so every figure on the demo's Driver pay screen is one
 * the product would actually have produced.
 */
async function payEverybody(
  c: Clients,
  companyId: string,
  loads: MadeLoad[],
  driverId: Map<string, string>,
): Promise<number> {
  const sequence = await c.admin
    .from('number_sequences')
    .select('next_value, prefix')
    .eq('company_id', companyId)
    .eq('name', 'settlement')
    .single();

  let number = sequence.data?.next_value ?? 1_000;
  const prefix = sequence.data?.prefix ?? '';
  let made = 0;

  // The eight weeks that have closed, newest last.
  for (let week = 9; week >= 2; week -= 1) {
    const end = daysAgo(week * 7);
    const start = daysAgo(week * 7 + 6);

    for (const driver of DRIVERS) {
      const mine = loads.filter(
        (load) =>
          load.driver === driver.name &&
          load.deliveredOn !== null &&
          load.deliveredOn >= day(start) &&
          load.deliveredOn <= day(end),
      );

      if (mine.length === 0) continue;

      const profile: PayProfile = {
        id: 'demo',
        basis: driver.percent === undefined ? 'per_mile' : 'percent',
        rateCents: driver.rate ?? 0,
        percentBp: driver.percent ?? 0,
        minimumCents: null,
        effectiveFrom: day(daysAgo(400)),
        effectiveTo: null,
      };

      const paid: PaidLoad[] = mine.map((load) => ({
        loadId: load.id,
        loadNumber: load.number,
        deliveredOn: load.deliveredOn as string,
        loadedMiles: load.miles,
        emptyMiles: load.empty,
        linehaulCents: load.linehaul,
        otherBilledCents: load.other,
        reimbursedCents: load.reimbursed,
        hasPod: true,
      }));

      const draft = buildDraft({
        periodStart: day(start),
        periodEnd: day(end),
        loads: paid,
        profiles: [profile],
        deductions: [
          {
            id: 'insurance',
            kind: 'insurance',
            description: 'Occupational accident',
            amountCents: 4_500,
            frequency: 'weekly',
            startsOn: day(daysAgo(400)),
            endsOn: null,
          },
          ...(driver.name === 'Ray Kim'
            ? [
                {
                  id: 'escrow',
                  kind: 'escrow',
                  description: 'Maintenance escrow',
                  amountCents: 10_000,
                  frequency: 'weekly' as const,
                  startsOn: day(daysAgo(400)),
                  endsOn: null,
                },
              ]
            : []),
        ],
        advances: [],
        carriedInCents: 0,
        percentBase: 'all_billed',
      });

      // Drafted, lined, then approved — the order the product does it in,
      // because an approved settlement refuses new lines (and should).
      const settlement = await c.admin
        .from('settlements')
        .insert({
          company_id: companyId,
          settlement_number: `${prefix}${number}`,
          driver_id: driverId.get(driver.name)!,
          period_start: day(start),
          period_end: day(end),
          gross_cents: draft.grossCents,
          deductions_cents: draft.deductionsCents,
          net_cents: draft.netCents,
        })
        .select('id')
        .single();

      if (settlement.error) throw new Error(`settlement: ${settlement.error.message}`);

      const lines = await c.admin.from('settlement_lines').insert(
        draft.lines.map((line, index) => ({
          company_id: companyId,
          settlement_id: settlement.data.id,
          kind: line.kind,
          load_id: line.loadId,
          description: line.description,
          amount_cents: line.amountCents,
          seq: index + 1,
          source: 'auto' as const,
        })),
      );
      if (lines.error) throw new Error(`settlement lines: ${lines.error.message}`);

      // The oldest are paid; the most recent two weeks are approved and
      // waiting on the bank.
      const settled = await c.admin
        .from('settlements')
        .update({
          status: week > 3 ? ('paid' as const) : ('approved' as const),
          approved_at: daysAgo(week * 7 - 1).toISOString(),
          paid_at: week > 3 ? daysAgo(week * 7 - 2).toISOString() : null,
          paid_reference: week > 3 ? `ACH batch ${4_400 + week}` : null,
        })
        .eq('company_id', companyId)
        .eq('id', settlement.data.id);

      if (settled.error) throw new Error(`settlement status: ${settled.error.message}`);

      number += 1;
      made += 1;
    }
  }

  await c.admin
    .from('number_sequences')
    .update({ next_value: number })
    .eq('company_id', companyId)
    .eq('name', 'settlement');

  return made;
}

// ---------------------------------------------------------------------------
// What it cost to run
// ---------------------------------------------------------------------------
async function spendMoney(
  c: Clients,
  companyId: string,
  loads: MadeLoad[],
  truckId: Map<string, string>,
  driverId: Map<string, string>,
  next: () => number,
): Promise<number> {
  const delivered = loads.filter((load) => load.deliveredOn !== null);

  // Miles by state: the two ends of each run, split down the middle. Typed in
  // until the routing server can split a route itself.
  const splits = delivered.flatMap((load) => {
    const total = load.miles + load.empty;

    if (load.fromState === load.toState) {
      return [{ company_id: companyId, load_id: load.id, state: load.fromState, miles: total }];
    }

    return [
      { company_id: companyId, load_id: load.id, state: load.fromState, miles: Math.round(total * 0.55) },
      { company_id: companyId, load_id: load.id, state: load.toState, miles: Math.round(total * 0.45) },
    ];
  });

  if (splits.length > 0) {
    const written = await c.admin.from('load_state_miles').insert(splits);
    if (written.error) throw new Error(`state miles: ${written.error.message}`);
  }

  // Fuel: what those miles actually burned, at about 6.2 miles a gallon, in
  // tanks of roughly 110 gallons.
  const quarter = quarterOf(day(new Date()));
  const { from } = quarterRange(quarter);
  const quarterStart = new Date(`${from}T12:00:00Z`);

  const inQuarter = delivered.filter((load) => (load.deliveredOn as string) >= from);
  const quarterMiles = inQuarter.reduce((total, load) => total + load.miles + load.empty, 0);
  const tanks = Math.max(1, Math.round(quarterMiles / 6.2 / 110));
  const gallonsEach = quarterMiles === 0 ? 0 : Math.round((quarterMiles / 6.2 / tanks) * 1_000) / 1_000;

  const daysIn = Math.max(
    1,
    Math.round((Date.now() - quarterStart.getTime()) / 86_400_000),
  );

  const fuel = Array.from({ length: tanks }, (_, index) => {
    const bought = new Date(quarterStart);
    bought.setUTCDate(bought.getUTCDate() + Math.floor((index * daysIn) / tanks));

    const load = inQuarter[index % Math.max(1, inQuarter.length)];
    const perGallon = 3.32 + next() * 0.38;

    return {
      company_id: companyId,
      bought_on: day(bought),
      state: index % 5 === 0 ? (load?.toState ?? 'TN') : (load?.fromState ?? 'TN'),
      gallons: gallonsEach,
      amount_cents: Math.round(gallonsEach * perGallon * 100),
      truck_id: truckId.get(load?.truck ?? '') ?? null,
      driver_id: driverId.get(load?.driver ?? '') ?? null,
      source: 'import' as const,
      card_unit: load?.truck ?? null,
      vendor: pick(next, ["Love's Travel Stop", 'Pilot', 'TA Petro', 'Road Ranger']),
      reference: `WEX-${880_000 + index}`,
    };
  });

  if (gallonsEach > 0) {
    const written = await c.admin.from('fuel_purchases').insert(fuel);
    if (written.error) throw new Error(`fuel: ${written.error.message}`);
  }

  // And the rest of what a fleet pays for.
  const kinds = [
    { category: 'tolls' as const, low: 1_800, high: 9_500, vendor: 'Oklahoma Turnpike' },
    { category: 'scales' as const, low: 900, high: 1_400, vendor: 'CAT Scale' },
    { category: 'repair' as const, low: 24_000, high: 180_000, vendor: 'Memphis Truck Centre' },
    { category: 'tires' as const, low: 48_000, high: 320_000, vendor: 'Southern Tire Mart' },
    { category: 'permits' as const, low: 6_000, high: 22_000, vendor: 'State of Texas' },
    { category: 'parking' as const, low: 1_500, high: 4_000, vendor: "Love's Travel Stop" },
  ];

  const expenses = Array.from({ length: 24 }, (_, index) => {
    const kind = kinds[index % kinds.length]!;
    const load = delivered[index % Math.max(1, delivered.length)];
    const spent = daysAgo(between(next, 2, 85));

    return {
      company_id: companyId,
      category: kind.category,
      spent_on: day(spent),
      amount_cents: between(next, kind.low, kind.high),
      vendor: kind.vendor,
      truck_id: truckId.get(load?.truck ?? '') ?? null,
      driver_id: kind.category === 'parking' ? (driverId.get(load?.driver ?? '') ?? null) : null,
      load_id: kind.category === 'tolls' ? (load?.id ?? null) : null,
      reimburse_driver: kind.category === 'parking',
    };
  });

  const spent = await c.admin.from('expenses').insert(expenses);
  if (spent.error) throw new Error(`expenses: ${spent.error.message}`);

  return fuel.length;
}

// ---------------------------------------------------------------------------
// Paperwork, and the cards a working Monday has on it
// ---------------------------------------------------------------------------
/** CDLs, medical cards and registrations, two of them about to run out. */
async function filePaperwork(
  c: Clients,
  companyId: string,
  driverId: Map<string, string>,
  truckId: Map<string, string>,
): Promise<void> {
  const papers = [
    ...DRIVERS.flatMap((driver, index) => [
      {
        company_id: companyId,
        driver_id: driverId.get(driver.name)!,
        kind: 'cdl' as const,
        expires_on: day(daysAgo(-(400 + index * 37))),
        note: 'Class A',
      },
      {
        company_id: companyId,
        driver_id: driverId.get(driver.name)!,
        kind: 'medical' as const,
        // Two of them are nearly out, which is what the compliance rule is
        // for and what a real fleet always has.
        expires_on: day(daysAgo(index === 1 ? -6 : index === 4 ? -24 : -(180 + index * 29))),
      },
    ]),
    ...TRUCKS.map((truck, index) => ({
      company_id: companyId,
      truck_id: truckId.get(truck.unit)!,
      kind: (index % 2 === 0 ? 'registration' : 'insurance') as 'registration' | 'insurance',
      expires_on: day(daysAgo(-(60 + index * 41))),
    })),
  ];

  const written = await c.admin.from('compliance_documents').insert(papers);
  if (written.error) throw new Error(`paperwork: ${written.error.message}`);
}

/**
 * What the worker would have put on Today by now.
 *
 * Written straight into suggestions, in the shape the rules produce, so the
 * inbox shows the kinds of thing a carrier actually finds there on a Monday
 * morning rather than an empty panel.
 */
async function putCardsOnToday(
  c: Clients,
  companyId: string,
  loads: MadeLoad[],
  driverId: Map<string, string>,
): Promise<void> {
  const { data: drafts } = await c.admin
    .from('invoices')
    .select('id, invoice_number, total_cents, customers(name)')
    .eq('company_id', companyId)
    .eq('status', 'draft')
    .limit(2);

  const needsDriver = loads.find((load) => load.status === 'booked');
  const detention = loads.find((load) => load.deliveredOn !== null);

  const money = (cents: number): string =>
    '$' + (cents / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const cards = [
    ...(drafts ?? []).map((invoice) => ({
      company_id: companyId,
      type: 'load.delivered',
      title:
        'Invoice ' + invoice.invoice_number + ' is ready for '
        + (invoice.customers?.name ?? 'the broker'),
      detail: money(invoice.total_cents) + '. Check it and send it.',
      subject_type: 'invoice',
      subject_id: invoice.id,
      dedupe_key: 'invoice.ready:' + invoice.id,
      action_name: 'open_invoice',
      action_params: { invoiceId: invoice.id },
      status: 'open' as const,
    })),
    ...(needsDriver === undefined
      ? []
      : [
          {
            company_id: companyId,
            type: 'load.booked',
            title: '#' + needsDriver.number + ' needs a driver',
            detail:
              needsDriver.customer + ' · ' + needsDriver.miles
              + ' miles · suggested: Ana Reyes',
            subject_type: 'load',
            subject_id: needsDriver.id,
            dedupe_key: 'load.assign:' + needsDriver.id,
            action_name: 'acknowledge',
            action_params: {},
            status: 'open' as const,
          },
        ]),
    ...(detention === undefined
      ? []
      : [
          {
            company_id: companyId,
            type: 'stop.departed',
            title: 'Detention on #' + detention.number,
            detail: '3 h 10 min over free time. Add the charge before the invoice goes.',
            subject_type: 'load',
            subject_id: detention.id,
            dedupe_key: 'detention:' + detention.id,
            action_name: 'acknowledge',
            action_params: {},
            status: 'open' as const,
          },
        ]),
    {
      company_id: companyId,
      type: 'compliance.expiring',
      title: 'Dee Baker’s medical card expires in 6 days',
      detail: 'Ask for the renewal before it runs out.',
      subject_type: 'driver',
      subject_id: driverId.get('Dee Baker') ?? null,
      dedupe_key: 'compliance:' + (driverId.get('Dee Baker') ?? 'dee') + ':medical',
      action_name: 'acknowledge',
      action_params: {},
      status: 'open' as const,
    },
  ];

  const written = await c.admin.from('suggestions').insert(cards);
  if (written.error) throw new Error(`suggestions: ${written.error.message}`);
}

// ---------------------------------------------------------------------------
// The shop
// ---------------------------------------------------------------------------
/**
 * Service schedules on every unit, and a shop history behind them.
 *
 * Arranged on purpose so the Maintenance screen shows what a real fleet shows
 * on a Monday: two services gone past, a couple due this week, the rest a
 * long way off, one truck actually in the shop, and three jobs finished in
 * the last few weeks whose cost is against the truck in Reports.
 *
 * The miles each oil change was "last done at" are set relative to the
 * truck's own odometer, so the figures stay true to the fleet above however
 * the demo changes.
 */
async function bookTheShop(
  c: Clients,
  companyId: string,
  truckId: Map<string, string>,
  trailerId: Map<string, string>,
): Promise<number> {
  // How far each truck is into its oil change, in miles. Negative means it
  // has gone past: unit 122 is 1,400 miles over, unit 104 is 300 short.
  const OIL_LEFT: Record<string, number> = {
    '101': 11_200,
    '104': 300,
    '109': 7_400,
    '112': 1_700,
    '117': 19_000,
    '122': -1_400,
    '131': 4_900,
    '208': 22_100,
  };

  // Days until the annual inspection comes round. Unit 112 is five days out,
  // unit 131 went past last week.
  const INSPECTION_LEFT: Record<string, number> = {
    '101': 118,
    '104': 212,
    '109': 64,
    '112': 5,
    '117': 301,
    '122': 47,
    '131': -6,
    '208': 266,
  };

  const schedules = [
    ...TRUCKS.flatMap((truck) => [
      {
        company_id: companyId,
        unit_type: 'truck' as const,
        truck_id: truckId.get(truck.unit)!,
        task: 'Oil change',
        interval_miles: 25_000,
        interval_days: null,
        // Last done 25,000 miles before it next comes round.
        last_done_on: day(daysAgo(70)),
        last_done_odometer: truck.odometer + (OIL_LEFT[truck.unit] ?? 10_000) - 25_000,
      },
      {
        company_id: companyId,
        unit_type: 'truck' as const,
        truck_id: truckId.get(truck.unit)!,
        task: 'DOT annual inspection',
        interval_miles: null,
        interval_days: 365,
        last_done_on: day(daysAgo(365 - (INSPECTION_LEFT[truck.unit] ?? 180))),
        last_done_odometer: null,
      },
    ]),
    ...TRAILERS.map((trailer, index) => ({
      company_id: companyId,
      unit_type: 'trailer' as const,
      trailer_id: trailerId.get(trailer.unit)!,
      task: 'Trailer inspection',
      interval_miles: null,
      interval_days: 365,
      last_done_on: day(daysAgo(365 - (90 + index * 46))),
      last_done_odometer: null,
    })),
  ];

  const written = await c.admin
    .from('maintenance_schedules')
    .insert(schedules)
    .select('id, task, truck_id');
  if (written.error) throw new Error(`maintenance schedules: ${written.error.message}`);

  const scheduleFor = (unit: string, task: string): string | null =>
    written.data.find((row) => row.truck_id === truckId.get(unit) && row.task === task)?.id ?? null;

  // What the shop has already done: the cost goes in expenses as a repair, and
  // the work order holds the expense so voiding it would take the cost back
  // out — the same two rows the product writes when a job is finished.
  const finished = [
    {
      unit: '117',
      description: 'Oil change, filters and a grease',
      vendor: 'Memphis Truck Centre',
      costCents: 48_500,
      daysBack: 54,
      task: 'Oil change',
    },
    {
      unit: '122',
      description: 'Two steer tyres and an alignment',
      vendor: 'Southern Tire, Nashville',
      costCents: 184_000,
      daysBack: 31,
      task: null,
    },
    {
      unit: '109',
      description: 'DOT annual inspection',
      vendor: 'Dallas Fleet Service',
      costCents: 39_000,
      daysBack: 12,
      task: 'DOT annual inspection',
    },
  ];

  let count = 0;

  for (const job of finished) {
    const on = day(daysAgo(job.daysBack));

    const expense = await c.admin
      .from('expenses')
      .insert({
        company_id: companyId,
        category: 'repair' as const,
        spent_on: on,
        amount_cents: job.costCents,
        vendor: job.vendor,
        note: `Work order: ${job.description}`,
        truck_id: truckId.get(job.unit)!,
      })
      .select('id')
      .single();
    if (expense.error) throw new Error(`shop expense ${job.unit}: ${expense.error.message}`);

    const order = await c.admin.from('work_orders').insert({
      company_id: companyId,
      unit_type: 'truck' as const,
      truck_id: truckId.get(job.unit)!,
      schedule_id: job.task === null ? null : scheduleFor(job.unit, job.task),
      description: job.description,
      status: 'done' as const,
      vendor: job.vendor,
      cost_cents: job.costCents,
      odometer_miles: TRUCKS.find((truck) => truck.unit === job.unit)!.odometer - 200,
      opened_on: day(daysAgo(job.daysBack + 3)),
      completed_on: on,
      expense_id: expense.data.id,
    });
    if (order.error) throw new Error(`work order ${job.unit}: ${order.error.message}`);
    count += 1;
  }

  // And what is in the shop now: one truck on the ramp, one job booked for
  // the morning. Neither has a cost yet beyond the quote.
  const open = await c.admin.from('work_orders').insert([
    {
      company_id: companyId,
      unit_type: 'truck' as const,
      truck_id: truckId.get('104')!,
      schedule_id: scheduleFor('104', 'Oil change'),
      description: 'Oil change and a coolant leak',
      status: 'in_progress' as const,
      vendor: 'Memphis Truck Centre',
      cost_cents: 92_000,
      odometer_miles: 512_400,
      opened_on: day(daysAgo(1)),
      note: 'Quoted for the leak; they will ring before doing it.',
    },
    {
      company_id: companyId,
      unit_type: 'truck' as const,
      truck_id: truckId.get('122')!,
      schedule_id: scheduleFor('122', 'Oil change'),
      description: 'Oil change — overdue',
      status: 'planned' as const,
      vendor: null,
      cost_cents: 0,
      odometer_miles: 604_200,
      opened_on: day(daysAgo(0)),
    },
  ]);
  if (open.error) throw new Error(`open work orders: ${open.error.message}`);

  return count + 2;
}

// ---------------------------------------------------------------------------
// The paperwork that travelled with the load
// ---------------------------------------------------------------------------
/**
 * A rate confirmation, a bill of lading and a proof of delivery on every
 * delivered load — real PDFs in storage, so they open from the load, go out
 * with the invoice packet, and let a week of pay close.
 *
 * The newest run is left without its POD on purpose — the driver has not
 * sent it in yet, which is the commonest thing in a carrier's week. The
 * settlement screen holding that load back is the exception that screen
 * exists to show: a demo where nothing is ever wrong teaches nobody what to
 * do when something is. One is enough to show it; two made half of last
 * week's drivers look unpaid.
 */
async function scanTheLoadPaperwork(
  c: Clients,
  companyId: string,
  loads: MadeLoad[],
): Promise<number> {
  const delivered = loads.filter((load) => load.deliveredOn !== null);
  if (delivered.length === 0) return 0;

  const company = await c.admin.from('companies').select('name').eq('id', companyId).single();
  if (company.error) throw new Error(`company name: ${company.error.message}`);

  const stops = await c.admin
    .from('load_stops')
    .select('load_id, seq, type, appt_start, facilities(name)')
    .eq('company_id', companyId)
    .order('seq', { ascending: true });
  if (stops.error) throw new Error(`stops for paperwork: ${stops.error.message}`);

  const docks = new Map<string, { from: string; to: string; pickedUp: string }>();
  for (const stop of stops.data ?? []) {
    const held = docks.get(stop.load_id) ?? { from: '', to: '', pickedUp: '' };
    const name = stop.facilities?.name ?? '';

    if (stop.type === 'pickup') {
      held.from = name;
      held.pickedUp = stop.appt_start === null ? '' : day(new Date(stop.appt_start));
    } else {
      held.to = name;
    }

    docks.set(stop.load_id, held);
  }

  // The newest one keeps its gap: somebody is still chasing that POD.
  const chasing = new Set(delivered.slice(-1).map((load) => load.id));

  const files: {
    company_id: string;
    storage_path: string;
    mime: string;
    size_bytes: number;
  }[] = [];
  const papers: { loadId: string; kind: 'rate_con' | 'bol' | 'pod'; path: string }[] = [];

  for (const load of delivered) {
    const where = docks.get(load.id) ?? { from: 'Shipper', to: 'Consignee', pickedUp: '' };

    const facts = {
      carrier: company.data.name,
      loadNumber: load.number,
      broker: load.customer,
      from: where.from === '' ? 'Shipper' : where.from,
      to: where.to === '' ? 'Consignee' : where.to,
      driver: load.driver,
      truck: `Unit ${load.truck}`,
      miles: load.miles,
      rateCents: load.linehaul + load.other,
      pickedUpOn: where.pickedUp === '' ? (load.deliveredOn as string) : where.pickedUp,
      deliveredOn: load.deliveredOn as string,
    };

    const kinds: ('rate_con' | 'bol' | 'pod')[] = chasing.has(load.id)
      ? ['rate_con', 'bol']
      : ['rate_con', 'bol', 'pod'];

    for (const kind of kinds) {
      const bytes = await paperFor(kind, facts);
      const path = `${companyId}/${load.id}/${kind}.pdf`;

      const put = await c.admin.storage
        .from('documents')
        .upload(path, bytes, { contentType: 'application/pdf', upsert: true });

      if (put.error) throw new Error(`upload ${path}: ${put.error.message}`);

      files.push({
        company_id: companyId,
        storage_path: path,
        mime: 'application/pdf',
        size_bytes: bytes.byteLength,
      });
      papers.push({ loadId: load.id, kind, path });
    }
  }

  const written = await c.admin.from('files').insert(files).select('id, storage_path');
  if (written.error) throw new Error(`document files: ${written.error.message}`);

  const fileId = new Map(written.data.map((row) => [row.storage_path, row.id] as const));

  const documents = await c.admin.from('documents').insert(
    papers.map((paper) => ({
      company_id: companyId,
      file_id: fileId.get(paper.path)!,
      kind: paper.kind,
      load_id: paper.loadId,
      // Read and agreed already: a rate con somebody still has to check would
      // put sixty cards on Today.
      extraction_status: 'confirmed' as const,
    })),
  );
  if (documents.error) throw new Error(`documents: ${documents.error.message}`);

  return papers.length;
}

/**
 * Point the carrier's driver login at one of its drivers.
 *
 * A membership with role "driver" and no driver_id is an account that can
 * sign in and then has nowhere to go: app/d/page.tsx sends it back to the
 * sign-in page, which sends it back to the app, which is a loop. The office
 * logins need no such link, because an owner is not a truck.
 */
async function linkTheDriverLogin(
  c: Clients,
  companyId: string,
  driverId: Map<string, string>,
): Promise<void> {
  const login = await c.admin
    .from('memberships')
    .select('id, users(name)')
    .eq('company_id', companyId)
    .eq('role', 'driver')
    .is('driver_id', null);

  if (login.error) throw new Error(`driver login: ${login.error.message}`);

  for (const membership of login.data ?? []) {
    // By name, so the person who signs in is the person whose loads they see.
    const id = driverId.get(membership.users?.name ?? '') ?? driverId.get(DRIVERS[0]!.name);
    if (id === undefined) continue;

    const linked = await c.admin
      .from('memberships')
      .update({ driver_id: id })
      .eq('id', membership.id);

    if (linked.error) throw new Error(`driver login: ${linked.error.message}`);
  }
}
