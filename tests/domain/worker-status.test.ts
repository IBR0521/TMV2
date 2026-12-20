import { describe, expect, it } from 'vitest';
import { pausedWords, workerStatus } from '@/domain/worker-status';

const now = new Date('2026-12-20T15:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;

describe('whether the worker is running', () => {
  it('is running when it said so a minute ago', () => {
    expect(workerStatus(ago(MIN), now)).toEqual({ paused: false });
  });

  it('lets one slow minute pass without a banner', () => {
    expect(workerStatus(ago(2 * MIN + 59_000), now).paused).toBe(false);
  });

  it('is paused after three minutes of silence', () => {
    expect(workerStatus(ago(3 * MIN), now)).toEqual({ paused: true, since: '3 minutes' });
  });

  it('says hours, then days', () => {
    expect(workerStatus(ago(61 * MIN), now)).toEqual({ paused: true, since: '1 hour' });
    expect(workerStatus(ago(47 * 60 * MIN), now)).toEqual({ paused: true, since: '47 hours' });
    expect(workerStatus(ago(3 * 24 * 60 * MIN), now)).toEqual({ paused: true, since: '3 days' });
  });

  it('is paused when it has never run', () => {
    expect(workerStatus(null, now)).toEqual({ paused: true, since: null });
  });
});

describe('what the banner says', () => {
  it('says how long, and what still works', () => {
    const words = pausedWords({ since: '12 minutes' });
    expect(words).toContain('Nothing has run by itself for 12 minutes.');
    expect(words).toContain('Loads can still be typed in.');
  });

  it('does not invent a time when it has never run', () => {
    expect(pausedWords({ since: null })).toMatch(/^Nothing has run by itself yet\./);
  });
});
