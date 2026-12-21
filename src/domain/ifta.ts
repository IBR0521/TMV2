/**
 * The quarterly IFTA return.
 *
 * Pure: no database, no network, no clock. Money is integer cents; gallons
 * and miles are not money and keep the precision a pump and an odometer
 * print.
 *
 * The arithmetic is carried over from v1's app/actions/ifta.ts as the build
 * plan asks — the corrected formula, not the code structure:
 *
 *   1. The fleet's own miles per gallon for the quarter: every mile driven
 *      divided by every gallon bought. Not a figure from settings, and not
 *      per truck: IFTA is filed for the fleet.
 *   2. Taxable gallons in a jurisdiction: the miles driven there at that
 *      fleet MPG — what the truck burned there.
 *   3. What is owed there: tax on what was burned, less credit for the tax
 *      already paid at the pump on what was bought there. A jurisdiction
 *      where more was bought than burned is a credit, and shows as one.
 *
 * Where v1 fell back to a made-up 25¢ a gallon for a jurisdiction whose rate
 * it did not have, this reports the gap instead. A return filed on an
 * invented rate is worse than one that is late.
 */
export type StateMiles = { state: string; miles: number };
export type StateGallons = { state: string; gallons: number; amountCents: number };
export type StateRate = { state: string; rate: number };

export type IftaLine = {
  state: string;
  miles: number;
  /** Miles ÷ fleet MPG: what the truck burned in that jurisdiction. */
  taxableGallons: number;
  /** What was actually bought there, tax already paid at the pump. */
  purchasedGallons: number;
  /** Dollars a gallon, as the jurisdiction publishes it. */
  rate: number | null;
  /** Positive is owed, negative is a credit. Zero when no rate is known. */
  taxCents: number;
  /** True when nobody has given us a rate for this jurisdiction and quarter. */
  rateMissing: boolean;
};

export type IftaQuarter = {
  lines: IftaLine[];
  totalMiles: number;
  totalGallons: number;
  /** The fleet's miles per gallon for the quarter. */
  fleetMpg: number;
  /** True when the MPG is the fallback rather than the fleet's own. */
  mpgEstimated: boolean;
  /** Why it is a fallback: no fuel bought, no miles split by state, or both. */
  missing: 'fuel' | 'miles' | 'both' | null;
  netTaxCents: number;
  /** Jurisdictions with miles but no published rate to work them out with. */
  missingRates: string[];
};

/**
 * What a fleet gets when it has miles but no fuel to divide them by — the
 * first quarter of using TruckMates, usually. Six and a half miles a gallon
 * is what a loaded class 8 does; it is a stand-in and the report says so.
 */
export const DEFAULT_FLEET_MPG = 6.5;

/** Three decimals on gallons, which is what a pump prints and a return wants. */
function gallons(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

export function buildIftaQuarter(input: {
  milesByState: readonly StateMiles[];
  fuelByState: readonly StateGallons[];
  rates: readonly StateRate[];
}): IftaQuarter {
  const rateOf = new Map(input.rates.map((entry) => [entry.state, entry.rate]));
  const boughtIn = new Map(input.fuelByState.map((entry) => [entry.state, entry.gallons]));

  const totalMiles =
    Math.round(input.milesByState.reduce((total, entry) => total + entry.miles, 0) * 10) / 10;
  const totalGallons = gallons(
    input.fuelByState.reduce((total, entry) => total + entry.gallons, 0),
  );

  // The fleet's own, when there is anything to work it out from.
  const mpgEstimated = totalGallons <= 0 || totalMiles <= 0;
  const fleetMpg = mpgEstimated
    ? DEFAULT_FLEET_MPG
    : Math.round((totalMiles / totalGallons) * 1_000) / 1_000;

  // Every jurisdiction that appears at all: miles driven, fuel bought, or
  // both. Fuel bought where nothing was driven is still a credit.
  const states = [
    ...new Set([
      ...input.milesByState.map((entry) => entry.state),
      ...input.fuelByState.map((entry) => entry.state),
    ]),
  ].sort();

  const lines: IftaLine[] = states.map((state) => {
    const miles =
      Math.round((input.milesByState.find((entry) => entry.state === state)?.miles ?? 0) * 10) / 10;
    const purchasedGallons = gallons(boughtIn.get(state) ?? 0);
    const taxableGallons = gallons(miles / fleetMpg);
    const rate = rateOf.get(state) ?? null;

    return {
      state,
      miles,
      taxableGallons,
      purchasedGallons,
      rate,
      // Rounded per jurisdiction, because that is how a return is filed: one
      // figure a line, not one figure rounded at the bottom.
      taxCents: rate === null ? 0 : Math.round((taxableGallons - purchasedGallons) * rate * 100),
      rateMissing: rate === null && miles > 0,
    };
  });

  return {
    lines,
    totalMiles,
    totalGallons,
    fleetMpg,
    mpgEstimated,
    // Which half is missing, because "no fuel recorded" on a quarter with
    // four thousand gallons in it is the kind of wrong that makes somebody
    // distrust the whole screen.
    missing:
      totalGallons <= 0 && totalMiles <= 0
        ? 'both'
        : totalGallons <= 0
          ? 'fuel'
          : totalMiles <= 0
            ? 'miles'
            : null,
    netTaxCents: lines.reduce((total, line) => total + line.taxCents, 0),
    missingRates: lines.filter((line) => line.rateMissing).map((line) => line.state),
  };
}

// ---------------------------------------------------------------------------
// Quarters
// ---------------------------------------------------------------------------
export type Quarter = { year: number; quarter: number };

/** The quarter a day falls in. */
export function quarterOf(date: string): Quarter {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));

  return { year, quarter: Math.floor((month - 1) / 3) + 1 };
}

/** The quarter before the one a day falls in: the one that can be filed. */
export function previousQuarter(date: string): Quarter {
  const now = quarterOf(date);

  return now.quarter === 1
    ? { year: now.year - 1, quarter: 4 }
    : { year: now.year, quarter: now.quarter - 1 };
}

/** The first and last day of a quarter. */
export function quarterRange(quarter: Quarter): { from: string; to: string } {
  const firstMonth = (quarter.quarter - 1) * 3 + 1;
  const from = `${quarter.year}-${String(firstMonth).padStart(2, '0')}-01`;

  const lastMonth = firstMonth + 2;
  const lastDay = new Date(Date.UTC(quarter.year, lastMonth, 0)).getUTCDate();
  const to = `${quarter.year}-${String(lastMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { from, to };
}

/** "Q3 2026", as a carrier says it. */
export function quarterLabel(quarter: Quarter): string {
  return `Q${quarter.quarter} ${quarter.year}`;
}

/** Whether a quarter has ended, and can therefore be filed. */
export function quarterIsOver(quarter: Quarter, today: string): boolean {
  return today > quarterRange(quarter).to;
}

/**
 * What a return still leaves out, in words, or null when nothing is missing.
 *
 * Found in review (22 December 2026): a $34.61 credit and a bright "Mark
 * filed" while four states had no rate loaded, which reads as finished when
 * it is not. The total says this under it, and filing stops being the next
 * step until it is null.
 */
export function returnLeftOut(missingRates: readonly string[], loadsWithoutMiles: number): string | null {
  const parts = [
    missingRates.length === 0 ? null : `no tax rate for ${missingRates.join(', ')}`,
    loadsWithoutMiles === 0
      ? null
      : `${loadsWithoutMiles} ${loadsWithoutMiles === 1 ? 'load' : 'loads'} with no miles by state`,
  ].filter((part): part is string => part !== null);

  return parts.length === 0 ? null : `Not complete: ${parts.join(' and ')}`;
}
