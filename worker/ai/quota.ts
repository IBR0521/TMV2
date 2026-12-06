import { serviceDb } from '../db';

/**
 * What the plan allows the reader to do this month.
 *
 * CLAUDE.md rule 6: the subscriptions row is the only source of the AI quota,
 * and rule 5 is that it is checked before every call. The check and the
 * increment are one statement in the database (tm_reserve_ai_document), so two
 * documents arriving together cannot both take the last place.
 *
 * The worker narrows every statement to one company itself — it holds the
 * service-role key, so nothing else does it for it.
 */
function thisMonth(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export type Reservation =
  | { ok: true; quota: number }
  | { ok: false; because: string };

export async function reserveDocument(companyId: string, now: Date): Promise<Reservation> {
  const db = serviceDb();

  const { data: plan, error } = await db
    .from('subscriptions')
    .select('ai_quota')
    .eq('company_id', companyId)
    .maybeSingle();

  if (error) throw new Error(`subscriptions: ${error.message}`);
  if (plan === null) {
    return { ok: false, because: 'This carrier has no plan on record, so nothing was read.' };
  }

  const { data: reserved, error: reserveError } = await db.rpc('tm_reserve_ai_document', {
    p_company_id: companyId,
    p_month: thisMonth(now),
    p_quota: plan.ai_quota,
  });

  if (reserveError) throw new Error(`tm_reserve_ai_document: ${reserveError.message}`);

  if (reserved !== true) {
    // Never a surprise bill (docs/spec/architecture.md, step 2). The document
    // is kept, the load is typed in, and next month it reads again.
    return {
      ok: false,
      because:
        `This month's ${plan.ai_quota} documents have all been read. `
        + 'The load can be typed in, or the plan changed in Settings.',
    };
  }

  return { ok: true, quota: plan.ai_quota };
}

/** What one model call cost. Called per call, so a document read twice records both. */
export async function recordCost(
  companyId: string,
  now: Date,
  costMicros: number,
): Promise<void> {
  if (costMicros <= 0) return;

  const { error } = await serviceDb().rpc('tm_record_ai_cost', {
    p_company_id: companyId,
    p_month: thisMonth(now),
    p_cost_micros: costMicros,
  });

  if (error) throw new Error(`tm_record_ai_cost: ${error.message}`);
}
