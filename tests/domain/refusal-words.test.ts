import { describe, expect, it } from 'vitest';
import { plainRefusal, refusalSentence } from '../../src/domain/rate-con';

/**
 * A document that was read but cannot be booked says why in one plain
 * sentence. "The reading does not hold up" made a BOL that was read perfectly
 * well sound like the AI had failed.
 */
describe('why a reading cannot be booked', () => {
  it('says what is missing, plainly', () => {
    expect(refusalSentence(['no pickup on the document', 'no rate on the document'])).toBe(
      'No pickup and no rate on it.',
    );
    expect(refusalSentence(['no rate on the document'])).toBe('No rate on it.');
  });

  it('keeps a problem it has no short form for', () => {
    expect(refusalSentence(['the charges come to 222000 cents, not the 240000 printed'])).toBe(
      'The charges come to 222000 cents, not the 240000 printed.',
    );
  });

  it('rewrites a sentence stored the old way', () => {
    expect(
      plainRefusal('The reading does not hold up: no pickup on the document; no rate on the document.'),
    ).toBe('No pickup and no rate on it.');
    expect(plainRefusal('Something else went wrong.')).toBe('Something else went wrong.');
    expect(plainRefusal(null)).toBeNull();
  });
});
