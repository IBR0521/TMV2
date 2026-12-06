import { describe, expect, it } from 'vitest';
import { categoryFor, checkReceipt, receiptWords, type ReceiptDraft } from '@/domain/receipt';

/**
 * A photographed receipt, checked before anybody is offered it.
 *
 * Same rule as the rate con reader's: a problem refuses the whole thing, an
 * uncertainty is flagged and left for a person. These figures end up on a tax
 * return and in a driver's pay, so nothing here is ever saved on its own.
 */
const TODAY = '2026-11-30';

const draft = (over: Partial<ReceiptDraft> = {}): ReceiptDraft => ({
  boughtOn: '2026-11-28',
  vendor: "Love's Travel Stop",
  amountCents: 42_900,
  gallons: 118.432,
  state: 'TN',
  category: 'fuel',
  problems: [],
  ...over,
});

describe('a fuel receipt that reads cleanly', () => {
  const checked = checkReceipt(draft(), TODAY);

  it('is usable, and it is fuel', () => {
    expect(checked.usable).toBe(true);
    expect(checked.kind).toBe('fuel');
    expect(checked.problems).toEqual([]);
    expect(checked.uncertain).toEqual([]);
  });

  it('reads back as one line somebody can check against the photo', () => {
    expect(receiptWords(draft(), checked)).toBe(
      "118.432 gallons, TN, $429.00 at Love's Travel Stop",
    );
  });
});

describe('a receipt with no total', () => {
  it('is refused rather than offered', () => {
    const checked = checkReceipt(draft({ amountCents: null }), TODAY);

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]).toContain('No total');
  });
});

describe('a day that cannot be right', () => {
  it('refuses one in the future', () => {
    expect(checkReceipt(draft({ boughtOn: '2027-01-01' }), TODAY).usable).toBe(false);
  });

  it('flags a missing one rather than inventing today', () => {
    const checked = checkReceipt(draft({ boughtOn: null }), TODAY);

    expect(checked.usable).toBe(true);
    expect(checked.uncertain.join(' ')).toContain('the day');
  });
});

describe('a fuel receipt missing what IFTA needs', () => {
  it('says so about the state', () => {
    const checked = checkReceipt(draft({ state: null }), TODAY);

    expect(checked.kind).toBe('fuel');
    expect(checked.uncertain.join(' ')).toContain('which state');
  });

  it('says so about the gallons', () => {
    const checked = checkReceipt(draft({ gallons: null, category: 'fuel' }), TODAY);

    expect(checked.uncertain.join(' ')).toContain('the gallons');
  });

  /** $429.00 for 11.8 gallons is $36 a gallon: one of the two was misread. */
  it('catches a price a gallon that cannot be', () => {
    const checked = checkReceipt(draft({ gallons: 11.8 }), TODAY);

    expect(checked.uncertain.join(' ')).toContain('the price a gallon');
  });
});

describe('a receipt that is not fuel', () => {
  const toll = draft({ category: 'tolls', gallons: null, state: null, amountCents: 1_480 });

  it('is an ordinary cost, and asks nothing about jurisdictions', () => {
    const checked = checkReceipt(toll, TODAY);

    expect(checked.kind).toBe('expense');
    expect(checked.uncertain.join(' ')).not.toContain('which state');
    expect(receiptWords(toll, checked)).toBe("$14.80 at Love's Travel Stop");
  });

  it('keeps only categories TruckMates has', () => {
    expect(categoryFor(draft({ category: 'tolls' }))).toBe('tolls');
    expect(categoryFor(draft({ category: 'Sundries' }))).toBe('other');
    expect(categoryFor(draft({ category: null }))).toBe('other');
  });
});

describe('what the model could not make out', () => {
  it('is carried through to the office, once each', () => {
    const checked = checkReceipt(
      draft({ vendor: null, problems: ['The bottom of the receipt is torn.'] }),
      TODAY,
    );

    expect(checked.uncertain).toContain('who was paid');
    expect(checked.uncertain).toContain('The bottom of the receipt is torn.');
  });
});
