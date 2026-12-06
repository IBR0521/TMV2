/**
 * What a factor actually pays.
 *
 * Pure: no database, no network, no clock. Money is integer cents and rates
 * are basis points — hundredths of a percent — for the same reason: 3.25% as
 * a float is 0.0325000000001 often enough to matter when it is applied to
 * every invoice a carrier writes.
 *
 * Most carriers this size factor. The factor pays most of the invoice within
 * a day, holds the rest back until the broker pays, and takes a fee out of
 * what it holds. A carrier who can see those three figures per invoice knows
 * what their money is worth; one who cannot is running on the factor's word.
 */
export type FactoringRates = {
  /** 9000 is 90%. */
  advanceRateBp: number;
  /** 300 is 3%. */
  feeRateBp: number;
};

export type FactoringSplit = {
  /** Paid now. */
  advanceCents: number;
  /** Held back until the broker pays. */
  reserveCents: number;
  /** The factor's cut, taken out of the reserve when it is released. */
  feeCents: number;
  /** What the carrier gets when the reserve is released. */
  releasedCents: number;
};

export function splitAdvance(totalCents: number, rates: FactoringRates): FactoringSplit {
  const advanceCents = Math.round((totalCents * rates.advanceRateBp) / 10_000);
  const feeCents = Math.round((totalCents * rates.feeRateBp) / 10_000);

  // The reserve is the remainder, not a second percentage: advance plus
  // reserve has to be the invoice, exactly, or a carrier's books never
  // reconcile with the factor's statement.
  const reserveCents = totalCents - advanceCents;

  return {
    advanceCents,
    reserveCents,
    feeCents,
    releasedCents: reserveCents - feeCents,
  };
}

/** Rates as a carrier says them out loud: "90% advance, 3% fee". */
export function ratesInWords(rates: FactoringRates): string {
  const percent = (bp: number): string => {
    const whole = bp / 100;
    return Number.isInteger(whole) ? `${whole}%` : `${whole.toFixed(2)}%`;
  };

  return `${percent(rates.advanceRateBp)} advance, ${percent(rates.feeRateBp)} fee`;
}

/**
 * Whether these rates leave the carrier anything when the reserve is
 * released. A fee bigger than the hold-back means the carrier owes money back
 * on every invoice, which is a deal nobody signs on purpose — almost always a
 * digit typed wrong in Settings.
 */
export function ratesLookWrong(rates: FactoringRates): string | null {
  if (rates.advanceRateBp + rates.feeRateBp > 10_000) {
    return 'The advance and the fee come to more than the invoice.';
  }
  return null;
}

export const FACTORING_STATUSES = [
  'submitted',
  'advanced',
  'reserve_released',
  'rejected',
  'charged_back',
] as const;

export type FactoringStatus = (typeof FACTORING_STATUSES)[number];

const STATUS_WORDS: Record<FactoringStatus, string> = {
  submitted: 'Sent to the factor',
  advanced: 'Advance paid',
  reserve_released: 'Reserve released',
  rejected: 'Refused',
  charged_back: 'Charged back',
};

export function factoringStatusLabel(status: FactoringStatus): string {
  return STATUS_WORDS[status];
}
