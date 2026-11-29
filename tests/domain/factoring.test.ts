import { describe, expect, it } from 'vitest';
import {
  factoringStatusLabel,
  ratesInWords,
  ratesLookWrong,
  splitAdvance,
} from '@/domain/factoring';

/**
 * A carrier's money, through a factor. The figures here are the ones they
 * check against the factor's statement, so the arithmetic has to agree with
 * it to the cent.
 */
const usual = { advanceRateBp: 9_000, feeRateBp: 300 };

describe('what the factor pays', () => {
  it('advances most of it now and holds the rest', () => {
    const split = splitAdvance(271_200, usual);

    expect(split.advanceCents).toBe(244_080);
    expect(split.reserveCents).toBe(27_120);
    expect(split.feeCents).toBe(8_136);
    expect(split.releasedCents).toBe(18_984);
  });

  // A carrier's books have to reconcile with the factor's statement, and the
  // reserve being a second percentage is how they stop doing that.
  it('always splits the invoice exactly', () => {
    for (const total of [271_200, 100_001, 33_333, 7, 999_999]) {
      const split = splitAdvance(total, { advanceRateBp: 8_750, feeRateBp: 325 });
      expect(split.advanceCents + split.reserveCents).toBe(total);
    }
  });

  it('handles a factor that advances everything', () => {
    const split = splitAdvance(100_000, { advanceRateBp: 10_000, feeRateBp: 400 });

    expect(split.advanceCents).toBe(100_000);
    expect(split.reserveCents).toBe(0);
    // Nothing held back to take the fee out of: the carrier owes it.
    expect(split.releasedCents).toBe(-4_000);
  });
});

describe('rates that look wrong', () => {
  it('says so when the carrier would owe money on every invoice', () => {
    expect(ratesLookWrong({ advanceRateBp: 9_900, feeRateBp: 500 })).toContain('more than');
  });

  it('is quiet about ordinary ones', () => {
    expect(ratesLookWrong(usual)).toBeNull();
    expect(ratesLookWrong({ advanceRateBp: 10_000, feeRateBp: 0 })).toBeNull();
  });
});

describe('the words', () => {
  it('are how a carrier says them out loud', () => {
    expect(ratesInWords(usual)).toBe('90% advance, 3% fee');
    expect(ratesInWords({ advanceRateBp: 8_750, feeRateBp: 325 })).toBe(
      '87.50% advance, 3.25% fee',
    );
  });

  it('name each status plainly', () => {
    expect(factoringStatusLabel('submitted')).toBe('Sent to the factor');
    expect(factoringStatusLabel('charged_back')).toBe('Charged back');
  });
});
