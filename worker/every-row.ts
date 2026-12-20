/**
 * Every row, not the first thousand.
 *
 * The database API hands back at most max_rows rows per request (1,000, in
 * supabase/config.toml and on the hosted project alike), and says nothing when
 * it stops there. The scheduled jobs asked for "every carrier" in one request,
 * so with more than a thousand carriers the ones after the first thousand were
 * skipped without a word: no week closed, no overdue invoice raised, no
 * licence warning. Found on 20 December 2026, when a local database full of
 * test carriers stopped building the newest one's pay week.
 *
 * The query is asked for in pages, ordered so no page repeats or misses a row,
 * and the result has the same { data, error } shape the callers already read.
 */
const PAGE = 500;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function everyRow<T>(
  page: (from: number, to: number) => Page<T>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return { data: rows, error };

    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE) return { data: rows, error: null };
  }
}
