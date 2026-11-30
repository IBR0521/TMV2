/**
 * What a photographed receipt turns into.
 *
 * Pure: no database, no network, no clock. A model reads a till roll and says
 * what it saw; this decides whether any of it can be used, and what it
 * becomes — a fuel purchase, which IFTA is filed from, or an ordinary cost.
 *
 * Nothing here is ever saved without somebody accepting it. A receipt read
 * off a crumpled thermal roll is the least reliable input in the product, and
 * the figures end up on a tax return and in a driver's pay.
 */
import { EXPENSE_CATEGORIES } from './expense-kinds';

export type ReceiptDraft = {
  /** YYYY-MM-DD, as printed. */
  boughtOn: string | null;
  /** Who was paid. */
  vendor: string | null;
  /** The total, in integer cents. */
  amountCents: number | null;
  /** Fuel only: how much went in, and where. */
  gallons: number | null;
  state: string | null;
  /** What the model thinks it is. */
  category: string | null;
  /** Anything it could not make out. */
  problems: string[];
};

export type ReceiptKind = 'fuel' | 'expense';

export type CheckedReceipt = {
  /** True when it can be offered to somebody at all. */
  usable: boolean;
  kind: ReceiptKind;
  /** What is wrong, in words for the office. */
  problems: string[];
  /** Fields a person should look at before accepting, in words. */
  uncertain: string[];
};

const STATES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL',
  'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT',
  'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI',
  'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC',
]);

export function isState(value: string | null): boolean {
  return value !== null && STATES.has(value.toUpperCase());
}

/**
 * Whether a reading is worth offering, and as what.
 *
 * The rule is the same as the rate con's (src/domain/rate-con.ts): a problem
 * refuses the whole thing, an uncertainty is flagged and left for a person.
 * A receipt with no amount on it is not a receipt we can do anything with; a
 * fuel receipt with no jurisdiction is a cost but not an IFTA line.
 */
export function checkReceipt(draft: ReceiptDraft, today: string): CheckedReceipt {
  const problems: string[] = [];
  const uncertain: string[] = [];

  if (draft.amountCents === null || draft.amountCents <= 0) {
    problems.push('No total could be read off it.');
  }

  if (draft.amountCents !== null && draft.amountCents > 2_000_00 * 10) {
    // $20,000 on one receipt is a decimal point in the wrong place.
    uncertain.push('the amount, which is high for a receipt');
  }

  if (draft.boughtOn === null) {
    uncertain.push('the day — nothing readable was printed');
  } else if (draft.boughtOn > today) {
    problems.push('The day on it is in the future.');
  }

  const looksLikeFuel =
    draft.category === 'fuel' || (draft.gallons !== null && draft.gallons > 0);

  if (looksLikeFuel) {
    if (draft.gallons === null || draft.gallons <= 0) {
      uncertain.push('the gallons');
    }
    if (!isState(draft.state)) {
      uncertain.push('which state it was pumped in, which IFTA needs');
    }
    if (
      draft.gallons !== null &&
      draft.gallons > 0 &&
      draft.amountCents !== null &&
      draft.amountCents > 0
    ) {
      // A gallon of diesel is somewhere between $2 and $8. Outside that, one
      // of the two numbers was misread.
      const perGallon = draft.amountCents / draft.gallons / 100;
      if (perGallon < 1.5 || perGallon > 9) {
        uncertain.push(`the price a gallon, which works out at $${perGallon.toFixed(2)}`);
      }
    }
  }

  if (draft.vendor === null) uncertain.push('who was paid');

  return {
    usable: problems.length === 0,
    kind: looksLikeFuel ? 'fuel' : 'expense',
    problems,
    uncertain: [...new Set([...uncertain, ...draft.problems])],
  };
}

/** The category to offer, kept to the ones TruckMates has. */
export function categoryFor(draft: ReceiptDraft): string {
  const said = (draft.category ?? '').toLowerCase();
  return (EXPENSE_CATEGORIES as readonly string[]).includes(said) ? said : 'other';
}

/** What the card says, in one line. */
export function receiptWords(draft: ReceiptDraft, checked: CheckedReceipt): string {
  const money =
    draft.amountCents === null
      ? 'an amount nobody could read'
      : `$${(draft.amountCents / 100).toFixed(2)}`;

  const where = draft.vendor === null ? '' : ` at ${draft.vendor}`;

  if (checked.kind === 'fuel') {
    const gallons = draft.gallons === null ? '' : `${draft.gallons} gallons, `;
    const state = isState(draft.state) ? `${draft.state}, ` : '';
    return `${gallons}${state}${money}${where}`.trim();
  }

  return `${money}${where}`;
}
