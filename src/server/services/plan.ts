import type { Access } from '@/domain/trial';
import { monthlyFor } from '@/domain/pricing';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { accessFor } from './access';
import { getEntitlements, type Entitlements } from './entitlements';

/**
 * What the Settings → Plan screen shows: the plan, what is being used against
 * it, and where the account stands.
 *
 * CLAUDE.md rule 6: the subscriptions row is the only source of the plan, the
 * truck limit and the AI quota, and it is read through getEntitlements. The
 * usage is counted here; nothing about it is stored, because a stored count
 * is a count that drifts.
 */
export type PlanView = {
  entitlements: Entitlements;
  access: Access;
  activeTrucks: number;
  /** What the published price makes of a fleet this size, for comparison. */
  monthlyCents: number;
  documentsRead: number;
  /** The month those reads are counted in, as YYYY-MM-01. */
  month: string;
};

export async function planView(ctx: Ctx): Promise<PlanView> {
  const month = `${new Date().toISOString().slice(0, 7)}-01`;

  const [entitlements, access, trucks, usage] = await Promise.all([
    getEntitlements(ctx),
    accessFor(ctx),
    ctx.db
      .from('trucks')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', ctx.companyId)
      .eq('status', 'active')
      .is('archived_at', null),
    ctx.db
      .from('ai_usage')
      .select('documents')
      .eq('company_id', ctx.companyId)
      .eq('month', month)
      .maybeSingle(),
  ]);

  if (trucks.error) fail(trucks.error, 'The trucks could not be counted.');

  const activeTrucks = trucks.count ?? 0;

  return {
    entitlements,
    access,
    activeTrucks,
    monthlyCents: monthlyFor(activeTrucks),
    documentsRead: usage.data?.documents ?? 0,
    month,
  };
}
