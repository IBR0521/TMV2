import { periodWords } from '@/domain/pay';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import type { DriverCtx } from './driver';

/**
 * My pay, D4 (docs/spec/screens.md).
 *
 * What a driver sees of their own settlements: the approved ones, newest
 * first, the lines that make each one up, and the statement to open. RLS does
 * the deciding (20261130000100_settlements.sql) — a draft the office is still
 * working on is invisible, and so is everybody else's pay.
 *
 * Read on the server every time rather than cached on the phone like loads
 * are. A driver does not need last month's pay at a dock with no signal, and
 * a phone that gets handed in should not be carrying it.
 */
export type DriverSettlementLine = {
  id: string;
  description: string;
  amountCents: number;
  loadNumber: string | null;
  /** Whether this driver has already asked about it. */
  questioned: boolean;
};

export type DriverSettlement = {
  id: string;
  settlementNumber: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  status: 'approved' | 'paid';
  grossCents: number;
  deductionsCents: number;
  carriedInCents: number;
  netCents: number;
  carriedOutCents: number;
  paidAt: string | null;
  hasStatement: boolean;
  lines: DriverSettlementLine[];
};

export async function myPay(ctx: DriverCtx): Promise<DriverSettlement[]> {
  const { data, error } = await ctx.db
    .from('settlements')
    .select('id, settlement_number, period_start, period_end, status, gross_cents, deductions_cents, carried_in_cents, net_cents, carried_out_cents, paid_at, statement_path')
    .eq('company_id', ctx.companyId)
    .order('period_end', { ascending: false })
    .limit(26);

  if (error) fail(error, 'Your pay could not be read.');
  if (data.length === 0) return [];

  const ids = data.map((row) => row.id);

  const { data: lines, error: lineError } = await ctx.db
    .from('settlement_lines')
    .select('id, settlement_id, description, amount_cents, seq, loads(load_number)')
    .eq('company_id', ctx.companyId)
    .in('settlement_id', ids)
    .order('seq', { ascending: true });

  if (lineError) fail(lineError, 'Your pay could not be read.');

  // Which lines this driver has already asked about, so the button can say
  // "Asked" rather than letting them ask twice and wonder.
  const { data: asked } = await ctx.db
    .from('suggestions')
    .select('action_params')
    .eq('company_id', ctx.companyId)
    .eq('type', 'settlement.questioned')
    .eq('status', 'open');

  const questioned = new Set(
    (asked ?? [])
      .map((row) => (row.action_params as { lineId?: unknown } | null)?.lineId)
      .filter((id): id is string => typeof id === 'string'),
  );

  return data
    .filter((row) => row.status === 'approved' || row.status === 'paid')
    .map((row) => ({
      id: row.id,
      settlementNumber: row.settlement_number,
      periodLabel: periodWords(row.period_start, row.period_end),
      periodStart: row.period_start,
      periodEnd: row.period_end,
      status: row.status === 'paid' ? ('paid' as const) : ('approved' as const),
      grossCents: row.gross_cents,
      deductionsCents: row.deductions_cents,
      carriedInCents: row.carried_in_cents,
      netCents: row.net_cents,
      carriedOutCents: row.carried_out_cents,
      paidAt: row.paid_at,
      hasStatement: row.statement_path !== null,
      lines: (lines ?? [])
        .filter((line) => line.settlement_id === row.id)
        .map((line) => ({
          id: line.id,
          description: line.description,
          amountCents: line.amount_cents,
          loadNumber: line.loads?.load_number ?? null,
          questioned: questioned.has(line.id),
        })),
    }));
}

/**
 * "Question this" on a line.
 *
 * It never changes a figure: an approved settlement is locked, and the
 * correction goes on next week as an adjustment line. All this does is put a
 * card in front of accounting with the driver's own words on it.
 */
export async function questionLine(
  ctx: DriverCtx,
  lineId: string,
  note: string,
): Promise<void> {
  const { error } = await ctx.db.rpc('question_settlement_line', {
    p_line_id: lineId,
    p_note: note,
  });

  if (error) {
    // The function's own words are the useful ones: "that line is not on a
    // statement of yours", "say what looks wrong".
    throw new ActionError(
      error.message.includes('statement of yours')
        ? 'That line is not on a statement of yours.'
        : 'Say what looks wrong, in a sentence.',
    );
  }
}
