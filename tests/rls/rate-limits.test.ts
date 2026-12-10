import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@/domain/roles';
import { RATE_BUCKETS } from '@/domain/limits';
import { adminDb, anonDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The limiter, against the real database.
 *
 * It is here rather than in tests/actions because the counting is the
 * database's job and because the part worth proving is what a session cannot
 * do: read the counters, reset them, or spend somebody else's. None of that
 * can be tested against a mock — a mock would just agree with me.
 *
 * docs/build-plan.md, phase 8 item 11.
 */
loadEnv({ path: ['.env.local', '.env'] });

let alpha: Carrier;
let beta: Carrier;
let admin: Client;

/**
 * The counters have no policy for anybody, so nothing holding a session can
 * look at them — this test included. It reads them as postgres, which is the
 * only way to see them at all, and that is the point.
 */
beforeAll(async () => {
  const db: Db = adminDb();
  [alpha, beta] = await Promise.all([
    createCarrier(db, 'LimitAlpha'),
    createCarrier(db, 'LimitBeta'),
  ]);

  admin = new Client({
    connectionString:
      process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  });
  await admin.connect();
}, 120_000);

afterAll(async () => {
  await admin?.end();
});

/** Start this person's bucket from nothing, so a count means what it says. */
async function clear(userId: string): Promise<void> {
  await admin.query('delete from public.rate_limits where subject = $1', [userId]);
}

type Verdict = { allowed: boolean; remaining: number; retry_after: number };

async function take(carrier: Carrier, who: Role, bucket: string): Promise<Verdict> {
  const { data, error } = await carrier.people[who].db.rpc('tm_rate_take', { p_bucket: bucket });
  if (error) throw new Error(`${bucket}: ${error.message}`);

  const verdict = (data as unknown as Verdict[])[0];
  if (verdict === undefined) throw new Error(`${bucket}: the limiter answered nothing`);
  return verdict;
}

describe('the rules', () => {
  it('has one for every bucket the code can ask about, and no more', async () => {
    const { rows } = await admin.query<{ bucket: string }>(
      'select bucket from public.rate_limit_rules order by bucket',
    );

    expect(rows.map((row) => row.bucket)).toEqual([...RATE_BUCKETS].sort());
  });

  /**
   * The numbers, written down twice on purpose. Raising a limit is a decision
   * somebody should have to make in two places and explain in a commit
   * message, not something that happens because a test was in the way.
   */
  it('are the numbers that were agreed', async () => {
    const { rows } = await admin.query<{
      bucket: string;
      allowance: number;
      per_seconds: number;
    }>('select bucket, allowance, per_seconds from public.rate_limit_rules order by bucket');

    expect(rows).toEqual([
      { bucket: 'company', allowance: 3, per_seconds: 3600 },
      { bucket: 'email', allowance: 60, per_seconds: 3600 },
      { bucket: 'import', allowance: 20, per_seconds: 3600 },
      { bucket: 'invite', allowance: 30, per_seconds: 3600 },
      { bucket: 'join', allowance: 10, per_seconds: 3600 },
      { bucket: 'sync', allowance: 180, per_seconds: 600 },
      { bucket: 'upload', allowance: 300, per_seconds: 300 },
    ]);
  });

  it('says why each one is what it is', async () => {
    const { rows } = await admin.query<{ bucket: string; because: string }>(
      'select bucket, because from public.rate_limit_rules',
    );

    for (const row of rows) {
      expect(row.because.length, `${row.bucket} has no reasoning next to it`).toBeGreaterThan(40);
    }
  });
});

describe('counting', () => {
  it('lets the allowance through and then refuses', async () => {
    await clear(alpha.people.owner.userId);

    // join: ten an hour.
    for (let i = 1; i <= 10; i += 1) {
      const verdict = await take(alpha, 'owner', 'join');
      expect(verdict.allowed, `call ${i} should have been allowed`).toBe(true);
      expect(verdict.remaining).toBe(10 - i);
    }

    const refused = await take(alpha, 'owner', 'join');
    expect(refused.allowed).toBe(false);
    expect(refused.remaining).toBe(0);
    // Something to put in front of a person: "try again in ...".
    expect(refused.retry_after).toBeGreaterThan(0);
    expect(refused.retry_after).toBeLessThanOrEqual(3600);
  });

  /**
   * The refused attempt counts too. Otherwise somebody hammering the door gets
   * one through every time the clock ticks over, which is a limiter that
   * rewards hammering.
   */
  it('keeps counting the tries it has already refused', async () => {
    await clear(alpha.people.owner.userId);

    for (let i = 0; i < 12; i += 1) await take(alpha, 'owner', 'join');

    const { rows } = await admin.query<{ hits: number }>(
      "select hits from public.rate_limits where subject = $1 and bucket = 'join'",
      [alpha.people.owner.userId],
    );

    expect(rows[0]?.hits).toBe(12);
  });

  it('keeps each bucket apart', async () => {
    await clear(alpha.people.owner.userId);

    for (let i = 0; i < 11; i += 1) await take(alpha, 'owner', 'join');
    expect((await take(alpha, 'owner', 'join')).allowed).toBe(false);

    // Having run out of one thing does not stop a different one.
    expect((await take(alpha, 'owner', 'upload')).allowed).toBe(true);
  });

  it('keeps each person apart, so one cannot shut another out', async () => {
    await clear(alpha.people.owner.userId);
    await clear(alpha.people.dispatcher.userId);

    for (let i = 0; i < 11; i += 1) await take(alpha, 'owner', 'join');
    expect((await take(alpha, 'owner', 'join')).allowed).toBe(false);

    // The colleague at the next desk is untouched. This is the reason the
    // function takes no subject: if it did, anyone could burn anyone's.
    const colleague = await take(alpha, 'dispatcher', 'join');
    expect(colleague.allowed).toBe(true);
    expect(colleague.remaining).toBe(9);
  });

  it('counts a driver, who belongs to no company the helpers can see', async () => {
    await clear(alpha.people.driver.userId);

    const verdict = await take(alpha, 'driver', 'sync');
    expect(verdict.allowed).toBe(true);
    expect(verdict.remaining).toBe(179);
  });
});

/**
 * The last link in the chain, with nothing mocked.
 *
 * The wrapper's own behaviour is tested against a mock in
 * tests/actions/wrapper.test.ts, and the counting against the database above.
 * What neither covers is the join between them: what supabase-js actually
 * hands back for a function that returns a table, and whether takeToken reads
 * it the right way round. A mock would have agreed with whatever I wrote.
 */
describe('the server reading the verdict', () => {
  it('turns what the database said into what the wrapper acts on', async () => {
    const { takeToken } = await import('@/server/services/limits');
    await clear(beta.people.dispatcher.userId);

    const first = await takeToken(beta.people.dispatcher.db, 'join');
    expect(first).toEqual({ allowed: true, remaining: 9, retryAfter: first.retryAfter });
    expect(first.retryAfter).toBeGreaterThan(0);

    for (let i = 0; i < 10; i += 1) await takeToken(beta.people.dispatcher.db, 'join');

    const refused = await takeToken(beta.people.dispatcher.db, 'join');
    expect(refused.allowed).toBe(false);
    expect(refused.remaining).toBe(0);
  });

  /**
   * A limiter that shuts the product when it cannot count has turned one bad
   * afternoon into everybody's. It lets the request through and tells Sentry.
   */
  it('lets the work through when it cannot count, rather than stopping everything', async () => {
    const { takeToken } = await import('@/server/services/limits');

    // 'nonsense' has no rule, so the function raises — the same shape of
    // failure as the database being unreachable.
    const verdict = await takeToken(
      beta.people.dispatcher.db,
      'nonsense' as unknown as Parameters<typeof takeToken>[1],
    );

    expect(verdict.allowed).toBe(true);
  });
});

describe('what a session cannot do', () => {
  it('cannot read the counters', async () => {
    const { error } = await alpha.people.owner.db.from('rate_limits').select('*');
    expect(error, 'a session read the rate limit counters').not.toBeNull();
  });

  it('cannot read the rules', async () => {
    const { error } = await alpha.people.owner.db.from('rate_limit_rules').select('*');
    expect(error, 'a session read the rate limit rules').not.toBeNull();
  });

  /** The whole value of the counter is that the person counted cannot clear it. */
  it('cannot reset its own counter', async () => {
    await clear(beta.people.owner.userId);
    for (let i = 0; i < 11; i += 1) await take(beta, 'owner', 'join');

    const { error } = await beta.people.owner.db
      .from('rate_limits')
      .delete()
      .eq('subject', beta.people.owner.userId);

    expect(error, 'a session deleted its own rate limit counter').not.toBeNull();

    // Still shut out.
    expect((await take(beta, 'owner', 'join')).allowed).toBe(false);
  });

  it('cannot raise its own allowance', async () => {
    const { error } = await beta.people.owner.db
      .from('rate_limit_rules')
      .update({ allowance: 1_000_000 })
      .eq('bucket', 'join');

    expect(error, 'a session rewrote a rate limit').not.toBeNull();
  });

  /** A name nobody wrote a rule for is our bug, and has to be loud. */
  it('cannot invent a bucket to get an unlimited one', async () => {
    const { error } = await alpha.people.owner.db.rpc('tm_rate_take', {
      p_bucket: 'anything-i-like',
    });

    expect(error).not.toBeNull();
    expect(error?.message).toMatch(/no rate limit called/);
  });

  it('gives an anonymous caller nothing at all', async () => {
    const { error } = await anonDb().rpc('tm_rate_take', { p_bucket: 'join' });
    expect(error, 'anon reached the limiter').not.toBeNull();
  });
});
