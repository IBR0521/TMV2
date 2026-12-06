/**
 * The published price (docs/spec/spec.md, Decisions — Pricing model).
 *
 * Pure: no database, no network, no clock. One place, because the landing
 * page, the pricing page, the trial banner and the Settings → Plan screen all
 * quote it, and a price that differs by a dollar between two screens is a
 * support ticket and a refund.
 *
 * Paddle holds the real prices a carrier is charged; this is what the site
 * says, and the two are checked against each other when the Paddle products
 * are set up.
 */
export const MONTHLY_CENTS = 9_900;
export const INCLUDED_TRUCKS = 5;
export const EXTRA_TRUCK_CENTS = 1_200;
/** Annual = two months free, so ten months' money for twelve. */
export const MONTHS_FREE_ON_ANNUAL = 2;
export const YEARLY_CENTS = MONTHLY_CENTS * (12 - MONTHS_FREE_ON_ANNUAL);

/** About 30 document reads a truck a month. */
export const AI_READS_PER_TRUCK = 30;

/** Dollars, with cents only when there are any: "$99", "$12.50", "$1,350". */
export function money(cents: number): string {
  const dollars = cents / 100;
  const written =
    cents % 100 === 0
      ? dollars.toLocaleString('en-US')
      : dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return `$${written}`;
}

/** The whole price in one line, for a subtitle or a trial banner. */
export function priceWords(): string {
  return (
    `${money(MONTHLY_CENTS)} a month for ${INCLUDED_TRUCKS} trucks, `
    + `then ${money(EXTRA_TRUCK_CENTS)} a truck`
  );
}

/** What a fleet of this size costs a month, before any annual discount. */
export function monthlyFor(trucks: number): number {
  const extra = Math.max(0, Math.ceil(trucks) - INCLUDED_TRUCKS);
  return MONTHLY_CENTS + extra * EXTRA_TRUCK_CENTS;
}

/** What it costs a year, with the two free months. */
export function yearlyFor(trucks: number): number {
  return monthlyFor(trucks) * (12 - MONTHS_FREE_ON_ANNUAL);
}

/** What a truck works out at, which is how a carrier compares software. */
export function perTruckCents(trucks: number): number {
  const fleet = Math.max(1, Math.ceil(trucks));
  return Math.round(monthlyFor(fleet) / fleet);
}
