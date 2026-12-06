import { beforeAll, describe, expect, it } from 'vitest';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * CLAUDE.md rule 1: "No database function callable by authenticated users takes
 * a company_id argument."
 *
 * A function like that is a hole straight through RLS — it is handed the
 * company id by whoever calls it, so a signed-in user who passes somebody
 * else's id reads or writes somebody else's business. And it is easy to create
 * by accident: Supabase's default privileges on the public schema grant EXECUTE
 * on every new function to anon and authenticated, so a plain
 * `revoke all ... from public` leaves the direct grant in place and the
 * function wide open. That is exactly what happened to the two phase 3b
 * functions below, and this sweep is what found it.
 *
 * The list comes from the database, so a function added in a later phase is
 * covered without anyone remembering to add it here.
 */
const admin: Db = adminDb();

let alpha: Carrier;

/**
 * A month of its own. The carrier fixture already puts a row in ai_usage for
 * the month the tests run in, and these tests are about what the counters do,
 * so they count somewhere nothing else has been.
 */
const MONTH = '2026-03-01';

beforeAll(async () => {
  alpha = await createCarrier(admin, 'Alpha');
}, 120_000);

describe('functions that take a company_id', () => {
  it('cannot be executed by a signed-in user', async () => {
    const { data, error } = await admin.rpc('tm_company_id_functions');

    expect(error).toBeNull();
    // Named, not just counted: a failure should say which function is open.
    expect(data?.map((row) => `${row.function_name}(${row.arguments})`) ?? []).toEqual([]);
  });
});

describe('the AI quota functions', () => {
  it('refuse the office, whatever it passes', async () => {
    const dispatcher = alpha.people.dispatcher.db;

    const reserve = await dispatcher.rpc('tm_reserve_ai_document', {
      p_company_id: alpha.companyId,
      p_month: MONTH,
      p_quota: 1_000_000,
    });
    const record = await dispatcher.rpc('tm_record_ai_cost', {
      p_company_id: alpha.companyId,
      p_month: MONTH,
      p_cost_micros: 1_000_000,
    });

    expect(reserve.error).not.toBeNull();
    expect(record.error).not.toBeNull();

    // And nothing was written by the attempt.
    const { data: usage } = await admin
      .from('ai_usage')
      .select('documents, cost_micros')
      .eq('company_id', alpha.companyId)
      .eq('month', MONTH);

    expect(usage ?? []).toEqual([]);
  });

  it('count a document against the quota once, and refuse the one after it', async () => {
    const reserve = (quota: number) =>
      admin.rpc('tm_reserve_ai_document', {
        p_company_id: alpha.companyId,
        // Any day in the month counts against the month.
        p_month: '2026-03-13',
        p_quota: quota,
      });

    expect((await reserve(2)).data).toBe(true);
    expect((await reserve(2)).data).toBe(true);
    // Two taken, two allowed: the third is refused rather than billed.
    expect((await reserve(2)).data).toBe(false);

    const { data: usage } = await admin
      .from('ai_usage')
      .select('month, documents')
      .eq('company_id', alpha.companyId)
      .eq('month', MONTH)
      .single();

    expect(usage?.month).toBe(MONTH);
    expect(usage?.documents).toBe(2);
  });

  it('accumulate a cost smaller than a cent instead of rounding it away', async () => {
    const cost = (micros: number) =>
      admin.rpc('tm_record_ai_cost', {
        p_company_id: alpha.companyId,
        p_month: '2026-03-13',
        p_cost_micros: micros,
      });

    // 600 micros is six hundredths of a cent: one rate con read by haiku.
    for (let i = 0; i < 200; i += 1) await cost(600);

    const { data: usage } = await admin
      .from('ai_usage')
      .select('cost_micros, cost_cents')
      .eq('company_id', alpha.companyId)
      .eq('month', MONTH)
      .single();

    expect(usage?.cost_micros).toBe(120_000);
    expect(usage?.cost_cents).toBe(12);
  });
});
