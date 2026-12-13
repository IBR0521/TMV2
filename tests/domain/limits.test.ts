import { describe, expect, it } from 'vitest';
import { RATE_BUCKETS, limitWords, waitWords } from '@/domain/limits';

/**
 * The sentence a person reads when they have been refused.
 *
 * Worth a test of its own because it is the only part of the limiter anybody
 * outside this codebase will ever see, and because "try again in 0 minutes"
 * is the kind of thing that ships.
 */
describe('how long to wait, in words', () => {
  it('never tells anyone to wait no time at all', () => {
    for (const seconds of [0, 1, 30, 59, 60, 61, 75]) {
      expect(waitWords(seconds)).toBe('in a minute');
    }
  });

  it('rounds up, so the second try is not refused as well', () => {
    expect(waitWords(76)).toBe('in 2 minutes');
    expect(waitWords(120)).toBe('in 2 minutes');
    expect(waitWords(121)).toBe('in 3 minutes');
    expect(waitWords(290)).toBe('in 5 minutes');
  });

  it('switches to hours rather than saying 60 minutes', () => {
    // 59 minutes is a true thing to say, and clearer than "in an hour".
    expect(waitWords(3540)).toBe('in 59 minutes');
    expect(waitWords(3600)).toBe('in an hour');
    expect(waitWords(3601)).toBe('in 2 hours');
  });
});

describe('what the refusal says', () => {
  it('says what happened and what to do, for every bucket', () => {
    for (const bucket of RATE_BUCKETS) {
      const words = limitWords(bucket, 300);

      expect(words).toMatch(/Try again in 5 minutes\.$/);
      // Plain English, and no numbers from inside the limiter: what the
      // allowance is is nobody's business but ours.
      expect(words).not.toMatch(/\b(429|limit|bucket|rate)\b/i);
      expect(words.length).toBeGreaterThan(20);
    }
  });

  it('reads as one sentence followed by the instruction', () => {
    expect(limitWords('upload', 60)).toBe('That is a lot of files at once. Try again in a minute.');
    expect(limitWords('join', 3600)).toBe('That is too many tries. Try again in an hour.');
  });
});
