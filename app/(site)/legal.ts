/**
 * Who TruckMates is, in law.
 *
 * NOT YET FILLED IN. The terms and the privacy notice quote these, and both
 * are published pages: an invented company name or address on a legal
 * document is worse than a visible gap, so the gaps are visible. The owner
 * fills these in before launch and the documents are reviewed by a lawyer
 * who practises where the company is registered — nothing here is legal
 * advice, and this file is the one place to change.
 *
 * docs/progress.md carries this as an open question.
 */
export const LEGAL = {
  /** The registered company, e.g. "TruckMates LLC". */
  name: '[legal entity — to be filled in]',
  /** Where it is registered, e.g. "Tashkent, Uzbekistan". */
  address: '[registered address — to be filled in]',
  /** Where a customer writes about the service. */
  supportEmail: '[support email — to be filled in]',
  /** Where a customer writes about their data. */
  privacyEmail: '[privacy email — to be filled in]',
  /** The day these documents last changed. */
  updatedOn: '2026-12-01',
} as const;

/** True while any of the above is still a placeholder. */
export function legalIsReady(): boolean {
  return !Object.values(LEGAL).some((value) => value.startsWith('['));
}
