import type { Json } from '../../src/server/db/database.types';
import { LOAD_STATUSES, type LoadStatus } from '../../src/domain/load';
import { draftInvoiceForLoad } from './draft-invoice';
import { matchImportedFuel } from './match-fuel';
import { moveLoadAuto } from './move-load';

/**
 * What an automatic action can actually do.
 *
 * A short, explicit list, because this is the code that acts on a carrier's
 * records without anybody clicking anything. Every handler reports what it did
 * so the audit entry can be honest about it, and a handler that decides the
 * move is no longer right says so instead of forcing it (CLAUDE.md rule 4).
 */
export type AutoOutcome = { done: boolean; because?: string; detail?: Json };

export type AutoHandler = (companyId: string, params: Record<string, unknown>) => Promise<AutoOutcome>;

export const AUTO_HANDLERS: Record<string, AutoHandler> = {
  /** Draft the invoice for a delivered load, and say so on Today. */
  draft_invoice: async (companyId, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    if (loadId === null) return { done: false, because: 'the action was missing the load' };

    const drafted = await draftInvoiceForLoad(companyId, loadId);

    if ('refused' in drafted) return { done: false, because: drafted.refused };

    return {
      done: true,
      detail: {
        invoiceId: drafted.invoiceId,
        invoiceNumber: drafted.invoiceNumber,
        blocked: drafted.blocked,
      },
    };
  },

  /**
   * Put imported fuel on the trucks it belongs to, and on the loads they
   * were running. What it cannot place keeps its card unit and waits on the
   * Fuel screen.
   */
  match_fuel: async (companyId) => {
    const result = await matchImportedFuel(companyId);

    return {
      done: result.matched > 0 || result.unmatched === 0,
      because:
        result.matched === 0 && result.unmatched > 0
          ? 'none of them could be matched to a truck'
          : undefined,
      detail: { ...result },
    };
  },

  /** Move a load along its own state machine. */
  move_load: async (companyId, params) => {
    const loadId = typeof params.loadId === 'string' ? params.loadId : null;
    const to =
      typeof params.to === 'string' && (LOAD_STATUSES as readonly string[]).includes(params.to)
        ? (params.to as LoadStatus)
        : null;

    if (loadId === null || to === null) {
      return { done: false, because: 'the action was missing the load or the status' };
    }

    const result = await moveLoadAuto(companyId, loadId, to);

    return result.moved
      ? { done: true, detail: { from: result.from, to } }
      : { done: false, because: result.because ?? 'it could not be moved' };
  },
};
