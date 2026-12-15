/**
 * Who TruckMates is, in law.
 *
 * Filled in by the owner on 15 December 2026. TruckMates is run by one
 * person, not a registered company, so it names the person and the country
 * and no street address: a home address does not belong on a public page.
 * When a company is registered, `name` and `basedIn` change here and the
 * wording in both documents ("an individual based in") changes with it.
 *
 * Nothing here is legal advice. The documents still want reading by a
 * lawyer before there are paying customers; docs/progress.md carries that.
 */
export const LEGAL = {
  /** Who operates TruckMates: a person, until there is a company. */
  name: 'Ibrohim Rakhmatov',
  /** The country they operate it from. */
  basedIn: 'Uzbekistan',
  /** Where a customer writes about the service. */
  supportEmail: 'support@truckmates-logistic.com',
  /** Where a customer writes about their data. One inbox for now. */
  privacyEmail: 'support@truckmates-logistic.com',
  /** The day these documents last changed. */
  updatedOn: '2026-12-15',
} as const;

/** True while any of the above is still a placeholder. */
export function legalIsReady(): boolean {
  return !Object.values(LEGAL).some((value) => value.startsWith('['));
}
