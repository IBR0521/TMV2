import { describe, expect, it } from 'vitest';
import { everyRow } from '../../worker/every-row';

/**
 * The scheduled jobs read every carrier through this. The API stops at 1,000
 * rows without saying so, which skipped every carrier after the first 1,000.
 */
function table(size: number, cap = 1_000) {
  const rows = Array.from({ length: size }, (_, index) => ({ id: index }));
  const asked: Array<[number, number]> = [];
  const page = (from: number, to: number) => {
    asked.push([from, to]);
    // What the API does: never more than the cap, whatever the range.
    return Promise.resolve({ data: rows.slice(from, Math.min(to + 1, from + cap)), error: null });
  };
  return { page, asked };
}

describe('everyRow', () => {
  it('reads past the API’s 1,000-row cap', async () => {
    const { page } = table(1_300);
    const { data, error } = await everyRow(page);
    expect(error).toBeNull();
    expect(data).toHaveLength(1_300);
    expect(new Set(data.map((row) => row.id)).size).toBe(1_300);
  });

  it('stops after a short page', async () => {
    const { page, asked } = table(10);
    const { data } = await everyRow(page);
    expect(data).toHaveLength(10);
    expect(asked).toHaveLength(1);
  });

  it('asks once more when the rows fill the last page exactly', async () => {
    const { page, asked } = table(1_000);
    expect((await everyRow(page)).data).toHaveLength(1_000);
    expect(asked).toHaveLength(3);
  });

  it('passes an error on', async () => {
    const { error } = await everyRow(() => Promise.resolve({ data: null, error: { message: 'down' } }));
    expect(error?.message).toBe('down');
  });
});
