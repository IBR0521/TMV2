/**
 * Demo costs: a quarter of fuel, a few expenses, and the miles by state that
 * an IFTA return is built from.
 *
 * Development only, and idempotent like the rest of the seed. The fuel is
 * spread across four jurisdictions so the IFTA screen has something real to
 * show, and one jurisdiction is deliberately left without a published rate —
 * which is what a quarter actually looks like when the rates have not been
 * loaded yet.
 */
import { quarterOf, quarterRange } from '../../src/domain/ifta';
import type { Clients } from './provision';

/** Published rates are per jurisdiction per quarter; these are a sample. */
const SAMPLE_RATES: { state: string; rate: number }[] = [
  { state: 'TN', rate: 0.27 },
  { state: 'GA', rate: 0.326 },
  { state: 'TX', rate: 0.2 },
];

const VENDORS = ["Love's Travel Stop", 'Pilot', 'TA Petro', "Buc-ee's"];

export async function seedCosts(
  c: Clients,
  companyId: string,
): Promise<{ added: boolean }> {
  const existing = await c.admin
    .from('fuel_purchases')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId);

  if (existing.error) throw new Error(`fuel: ${existing.error.message}`);
  if ((existing.count ?? 0) > 0) return { added: false };

  const today = new Date().toISOString().slice(0, 10);
  // The quarter the demo's delivered loads are in, so the return has both
  // halves: miles by state and the fuel that went with them.
  const quarter = quarterOf(today);
  const { from } = quarterRange(quarter);

  const { data: trucks } = await c.admin
    .from('trucks')
    .select('id, unit_number')
    .eq('company_id', companyId)
    .order('unit_number', { ascending: true });

  const { data: drivers } = await c.admin
    .from('drivers')
    .select('id, name')
    .eq('company_id', companyId)
    .limit(3);

  if (trucks === null || trucks.length === 0) return { added: false };

  // The rates, as a published file would load them. TN, GA and TX only: AL
  // is left out on purpose, so the screen shows what a missing rate looks
  // like rather than pretending every jurisdiction is always there.
  const rates = await c.admin.from('ifta_tax_rates').upsert(
    SAMPLE_RATES.map((entry) => ({
      state: entry.state,
      year: quarter.year,
      quarter: quarter.quarter,
      rate: entry.rate,
      source: 'sample — replace with the published rates each quarter',
    })),
    { onConflict: 'state,year,quarter' },
  );
  if (rates.error) throw new Error(`ifta rates: ${rates.error.message}`);

  // A quarter of fuel: forty tanks across four jurisdictions and three
  // trucks, every one of them already on its truck.
  // Spread across the quarter so far rather than two days apart from its
  // first day, which on the first week of a quarter would put most of them
  // in the future.
  const daysIn = Math.max(
    1,
    Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
    ),
  );

  // How much fuel those miles would actually burn. Forty tanks against two
  // thousand miles would show a fleet doing half a mile to the gallon, and a
  // demo that cannot be believed is worse than no demo.
  const { data: delivered } = await c.admin
    .from('loads')
    .select('total_miles, empty_miles')
    .eq('company_id', companyId)
    .eq('status', 'delivered');

  const quarterMiles = (delivered ?? []).reduce(
    (total, load) => total + (load.total_miles ?? 0) + (load.empty_miles ?? 0),
    0,
  );

  // A loaded class 8 does about 6.2 miles to the gallon, and a tank is
  // roughly 110 gallons.
  const tanks = Math.max(1, Math.round(quarterMiles / 6.2 / 110));

  const fuel = Array.from({ length: tanks }, (_, index) => {
    const bought = new Date(`${from}T12:00:00Z`);
    bought.setUTCDate(bought.getUTCDate() + Math.floor((index * daysIn) / Math.max(1, tanks)));

    const truck = trucks[index % Math.min(3, trucks.length)]!;
    // The tanks add up to the fuel those miles burned, give or take the
    // rounding, so the return shows a believable miles-per-gallon.
    const gallons = Math.round((quarterMiles / 6.2 / tanks) * 1_000) / 1_000;
    const perGallon = 3.39 + ((index % 9) * 0.02);

    return {
      company_id: companyId,
      bought_on: bought.toISOString().slice(0, 10),
      state: (['TN', 'GA', 'TX', 'AL'] as const)[index % 4]!,
      gallons: Math.round(gallons * 1_000) / 1_000,
      amount_cents: Math.round(gallons * perGallon * 100),
      truck_id: truck.id,
      driver_id: drivers?.[index % Math.max(1, drivers.length)]?.id ?? null,
      source: 'import' as const,
      card_unit: truck.unit_number,
      vendor: VENDORS[index % VENDORS.length]!,
      reference: `DEMO-FUEL-${index}`,
    };
  });

  const written = await c.admin.from('fuel_purchases').insert(fuel);
  if (written.error) throw new Error(`fuel: ${written.error.message}`);

  // A handful of the other things a fleet pays for.
  const expenses = [
    { category: 'tolls' as const, amount_cents: 4_280, vendor: 'Oklahoma Turnpike' },
    { category: 'scales' as const, amount_cents: 1_200, vendor: 'CAT Scale' },
    { category: 'repair' as const, amount_cents: 86_500, vendor: 'Memphis Truck Centre' },
    { category: 'permits' as const, amount_cents: 12_000, vendor: 'State of Texas' },
    { category: 'parking' as const, amount_cents: 3_500, vendor: "Love's Travel Stop" },
  ].map((entry, index) => {
    const spent = new Date(`${from}T12:00:00Z`);
    spent.setUTCDate(spent.getUTCDate() + Math.floor(((index + 1) * daysIn) / 6));

    return {
      company_id: companyId,
      ...entry,
      spent_on: spent.toISOString().slice(0, 10),
      truck_id: trucks[index % trucks.length]!.id,
      // The parking one was paid by the driver out of their own pocket, so
      // it shows what a reimbursement looks like.
      driver_id: entry.category === 'parking' ? (drivers?.[0]?.id ?? null) : null,
      reimburse_driver: entry.category === 'parking' && drivers?.[0] !== undefined,
    };
  });

  const spent = await c.admin.from('expenses').insert(expenses);
  if (spent.error) throw new Error(`expenses: ${spent.error.message}`);

  // Miles by state on the delivered loads, which is what the return is built
  // from. Typed in until the routing server splits a route itself (7b).
  const { data: forSplitting } = await c.admin
    .from('loads')
    .select('id, total_miles')
    .eq('company_id', companyId)
    .eq('status', 'delivered')
    .not('total_miles', 'is', null);

  const splits = (forSplitting ?? []).flatMap((load) => {
    const miles = load.total_miles ?? 0;
    if (miles === 0) return [];

    // A plausible split for a run through the south east.
    const shares: { state: string; share: number }[] = [
      { state: 'TN', share: 0.35 },
      { state: 'GA', share: 0.27 },
      { state: 'TX', share: 0.23 },
      { state: 'AL', share: 0.15 },
    ];

    return shares.map((entry) => ({
      company_id: companyId,
      load_id: load.id,
      state: entry.state,
      miles: Math.round(miles * entry.share),
    }));
  });

  if (splits.length > 0) {
    const stateMiles = await c.admin.from('load_state_miles').insert(splits);
    if (stateMiles.error) throw new Error(`state miles: ${stateMiles.error.message}`);
  }

  return { added: true };
}
