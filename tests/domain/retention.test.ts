import { describe, expect, it } from 'vitest';
import { positionCutoff } from '@/domain/retention';

describe('how long a location is kept', () => {
  it('is thirty days back from now', () => {
    expect(positionCutoff(new Date('2026-12-31T12:00:00Z')).toISOString()).toBe(
      '2026-12-01T12:00:00.000Z',
    );
  });
});
