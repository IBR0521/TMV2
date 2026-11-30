import { serviceDb } from '../db';

/**
 * Putting imported fuel on the right truck, and on the load it was running.
 *
 * docs/spec/spec.md, Event catalog — fuel_import.completed: "Purchases
 * matched to trucks and loads. Auto, suggest: fix unmatched."
 *
 * A fuel card writes the unit however the carrier set it up years ago: "117",
 * "TRK117", "0117", "117 - Ortega". The match is on the digits and letters
 * that matter, which catches every one of those without catching unit 11 as
 * unit 117.
 *
 * What it will not do is guess. A row it cannot place keeps its card_unit and
 * waits on the Fuel screen, where somebody who knows the fleet puts it right
 * in one click — and the card says how many are waiting.
 */
export type Matched = { matched: number; unmatched: number; loads: number };

/** "TRK-117 / Ortega" -> "trk117ortega"; "0117" -> "0117". */
function loosen(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The ways a unit number can be written, for matching a card's own spelling. */
function formsOf(unit: string): string[] {
  const loose = loosen(unit);
  const digits = loose.replace(/^0+/, '');

  return [...new Set([loose, digits, `trk${digits}`, `truck${digits}`, `unit${digits}`])].filter(
    (form) => form !== '',
  );
}

export async function matchImportedFuel(companyId: string): Promise<Matched> {
  const db = serviceDb();

  const { data: waiting, error } = await db
    .from('fuel_purchases')
    .select('id, bought_on, card_unit')
    .eq('company_id', companyId)
    .is('truck_id', null)
    .not('card_unit', 'is', null);

  if (error) throw new Error(`fuel_purchases: ${error.message}`);
  if (waiting === null || waiting.length === 0) return { matched: 0, unmatched: 0, loads: 0 };

  const { data: trucks, error: truckError } = await db
    .from('trucks')
    .select('id, unit_number')
    .eq('company_id', companyId)
    .is('archived_at', null);

  if (truckError) throw new Error(`trucks: ${truckError.message}`);

  // Every spelling of every unit, pointing at its truck. Two trucks whose
  // numbers reduce to the same thing are left out of the map entirely: a
  // guess between them would be worse than asking.
  const byForm = new Map<string, string | null>();
  for (const truck of trucks ?? []) {
    for (const form of formsOf(truck.unit_number)) {
      byForm.set(form, byForm.has(form) ? null : truck.id);
    }
  }

  let matched = 0;
  let loads = 0;

  for (const row of waiting) {
    const truckId = byForm.get(loosen(row.card_unit ?? '')) ?? null;
    if (truckId === null) continue;

    // The load that truck was on that day, where there was one: fuel belongs
    // to a load's cost, and nobody wants to pick it off a list.
    const { data: onThatDay } = await db
      .from('loads')
      .select('id, driver_id, delivered_at')
      .eq('company_id', companyId)
      .eq('truck_id', truckId)
      .lte('dispatched_at', `${row.bought_on}T23:59:59Z`)
      .order('dispatched_at', { ascending: false })
      .limit(5);

    const load =
      (onThatDay ?? []).find(
        (candidate) =>
          candidate.delivered_at === null ||
          candidate.delivered_at.slice(0, 10) >= row.bought_on,
      ) ?? null;

    const { error: written } = await db
      .from('fuel_purchases')
      .update({
        truck_id: truckId,
        load_id: load?.id ?? null,
        driver_id: load?.driver_id ?? null,
      })
      .eq('company_id', companyId)
      .eq('id', row.id);

    if (written) throw new Error(`fuel_purchases: ${written.message}`);

    matched += 1;
    if (load !== null) loads += 1;
  }

  const { count } = await db
    .from('fuel_purchases')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .is('truck_id', null);

  return { matched, unmatched: count ?? 0, loads };
}
