import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb, createAccount, signIn, type Db } from '../support/supabase';

/**
 * The founding carriers: sign-up gives the first ten six months free, and
 * never an eleventh (owner, 15 December 2026).
 *
 * The places are counted over the whole database, and other files sign
 * carriers up while this one runs, so the test does not guess which sign-up
 * gets which. It signs a dozen up at once — which is also what proves the
 * lock: without it, sign-ups in the same moment could each see nine places
 * taken and all take the tenth — and then checks what must be true whatever
 * order they landed in.
 */
const admin: Db = adminDb();
const DAY = 86_400_000;

async function signUp(i: number): Promise<string> {
  const tag = randomUUID().slice(0, 8);
  const email = `owner-${tag}@founding.test`;
  await createAccount(admin, email, `Founding ${i}`);
  const db = await signIn(email);
  const { data, error } = await db.rpc('tm_create_company_with_owner', {
    p_name: `Founding ${i} ${tag}`,
    p_mc_number: '',
    p_dot_number: '',
    p_timezone: 'America/Chicago',
  });
  if (error) throw new Error(`sign up ${i}: ${error.message}`);
  return data as string;
}

describe('founding places', () => {
  it('go to the first ten carriers, six months each, and then the trial is 14 days', async () => {
    const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => signUp(i)));

    const { data: mine, error } = await admin
      .from('subscriptions')
      .select('company_id, plan, status, trial_ends_at, created_at')
      .in('company_id', ids);
    if (error) throw new Error(error.message);
    expect(mine).toHaveLength(12);

    for (const row of mine!) {
      expect(row.status).toBe('trialing');
      const days = (new Date(row.trial_ends_at!).getTime() - new Date(row.created_at).getTime()) / DAY;
      if (row.plan === 'founding') {
        expect(days).toBeGreaterThanOrEqual(181);
        expect(days).toBeLessThanOrEqual(184);
      } else {
        expect(row.plan).toBe('starter');
        expect(Math.round(days)).toBe(14);
      }
    }

    // Twelve sign-ups always fill whatever places were left, and never more.
    const { count, error: countError } = await admin
      .from('subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('plan', 'founding');
    if (countError) throw new Error(countError.message);
    expect(count).toBe(10);
    expect(mine!.filter((row) => row.plan === 'starter').length).toBeGreaterThanOrEqual(2);
  }, 120_000);
});
