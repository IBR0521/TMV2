import * as Sentry from '@sentry/nextjs';
import { type RateBucket, type Verdict } from '@/domain/limits';
import type { Db } from '../db/client';

/**
 * Ask the database whether this session may do one more of something.
 *
 * The counter is in Postgres (CLAUDE.md rule 5 rules out Redis, and a counter
 * in Node memory is no counter at all: Vercel runs many instances and
 * recycles them, so each one would hand out the whole allowance and then
 * forget it). The function takes no subject and no allowance, so a session can
 * only ever spend its own budget, by rules it cannot read. The reasoning is
 * written out in supabase/migrations/20261210000100_rate_limits.sql.
 */
export async function takeToken(db: Db, bucket: RateBucket): Promise<Verdict> {
  const { data, error } = await db.rpc('tm_rate_take', { p_bucket: bucket });

  if (error) {
    // Two ways this lands here: a bucket with no rule, which is our bug and
    // the function raises loudly for; or the database being unreachable, in
    // which case every other query in this request is failing too.
    //
    // It lets the request through. A limiter that shuts the whole product when
    // it cannot count has turned one carrier's bad afternoon into everybody's,
    // and what it is protecting against — somebody spending our money in a
    // loop — is survivable for the minutes this is broken. It is logged, so
    // "the limiter is down" is something we find out from Sentry rather than
    // from the bill.
    Sentry.captureException(error, { tags: { limiter: bucket } });
    console.error('[limits]', bucket, error.message);
    return { allowed: true, remaining: 0, retryAfter: 0 };
  }

  // The function returns one row; supabase-js gives back an array for a
  // table-returning function.
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    Sentry.captureMessage(`the limiter answered nothing for ${bucket}`);
    return { allowed: true, remaining: 0, retryAfter: 0 };
  }

  return {
    allowed: row.allowed === true,
    remaining: row.remaining ?? 0,
    retryAfter: row.retry_after ?? 0,
  };
}
