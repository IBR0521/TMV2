/**
 * What a person is told when they have asked for too much too fast.
 *
 * The numbers themselves are not here: they live in rate_limit_rules, because
 * a limit the browser could read is a limit the browser could argue with, and
 * because the only thing that can safely count is the thing being asked.
 * supabase/migrations/20261210000100_rate_limits.sql has them, with the
 * reasoning next to each one.
 *
 * What is here is the sentence, because a refusal nobody understands is a bug
 * report. "Try again in 4 minutes" tells someone what to do; "429" does not.
 */

/**
 * Every limited thing. A bucket not in rate_limit_rules raises rather than
 * passing silently, so this union and that table cannot drift apart without a
 * test failing (tests/rls/rate-limits.test.ts).
 */
export const RATE_BUCKETS = [
  'upload',
  'email',
  'invite',
  'join',
  'company',
  'import',
  'sync',
] as const;

export type RateBucket = (typeof RATE_BUCKETS)[number];

export type Verdict = { allowed: boolean; remaining: number; retryAfter: number };

/**
 * How long to wait, in the words a person would use. Rounded up, because
 * telling someone to come back in a minute when it is really ninety seconds
 * earns a second refusal.
 */
export function waitWords(seconds: number): string {
  if (seconds <= 75) return 'in a minute';

  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in ${minutes} minutes`;

  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? 'in an hour' : `in ${hours} hours`;
}

const SUBJECT: Record<RateBucket, string> = {
  upload: 'That is a lot of files at once.',
  email: 'That is a lot of email at once.',
  invite: 'That is a lot of invitations at once.',
  join: 'That is too many tries.',
  company: 'That is more carriers than one account sets up.',
  import: 'That is a lot of imports at once.',
  sync: 'The app is asking too often.',
};

/** The whole sentence: what happened, then what to do about it. */
export function limitWords(bucket: RateBucket, retryAfter: number): string {
  return `${SUBJECT[bucket]} Try again ${waitWords(retryAfter)}.`;
}
