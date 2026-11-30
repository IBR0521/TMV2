import { randomUUID } from 'node:crypto';
import { periodWords } from '@/domain/pay';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { buildStatement, type Statement } from '../packet/statement';
import { BUCKET } from './documents';

/**
 * The pay statement: building it, filing it, and handing it to the driver.
 *
 * The drawing is src/server/packet/statement.ts, which takes data and returns
 * bytes. This is the half that fetches and stores, with the signed-in
 * session — so RLS decides whose settlement can be turned into a statement,
 * and a driver signing a link can only ever sign their own.
 *
 * It is built when a settlement is approved, because that is the moment the
 * figures stop moving. An approved settlement cannot be changed (the trigger
 * in 20261130000100_settlements.sql says so), which is what makes a stored
 * PDF safe: it can never disagree with the rows it came from.
 */
export async function buildStatementFor(ctx: Ctx, settlementId: string): Promise<string> {
  const { data: settlement, error } = await ctx.db
    .from('settlements')
    .select('id, settlement_number, driver_id, period_start, period_end, gross_cents, deductions_cents, carried_in_cents, carried_out_cents, net_cents, approved_at, drivers(name)')
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .maybeSingle();

  if (error) fail(error, 'That settlement could not be read.');
  if (settlement === null) throw new ActionError('That settlement is no longer there.');

  const [lines, company] = await Promise.all([
    ctx.db
      .from('settlement_lines')
      .select('description, amount_cents, seq, loads(load_number)')
      .eq('company_id', ctx.companyId)
      .eq('settlement_id', settlementId)
      .order('seq', { ascending: true }),
    ctx.db
      .from('companies')
      .select('name, address')
      .eq('id', ctx.companyId)
      .single(),
  ]);

  if (lines.error) fail(lines.error, 'That settlement’s lines could not be read.');
  if (company.error) fail(company.error, 'This company could not be read.');

  const forPdf: Statement = {
    settlementNumber: settlement.settlement_number,
    carrierName: company.data.name,
    carrierAddress: company.data.address,
    driverName: settlement.drivers?.name ?? 'Driver',
    periodLabel: periodWords(settlement.period_start, settlement.period_end),
    periodStart: settlement.period_start,
    periodEnd: settlement.period_end,
    lines: lines.data.map((line) => ({
      description: line.description,
      amountCents: line.amount_cents,
      loadNumber: line.loads?.load_number ?? null,
    })),
    grossCents: settlement.gross_cents,
    deductionsCents: settlement.deductions_cents,
    carriedInCents: settlement.carried_in_cents,
    netCents: settlement.net_cents,
    carriedOutCents: settlement.carried_out_cents,
    approvedOn: settlement.approved_at === null ? null : settlement.approved_at.slice(0, 10),
  };

  const bytes = await buildStatement(forPdf);

  const path =
    `${ctx.companyId}/statements/${settlement.settlement_number}-${randomUUID().slice(0, 8)}.pdf`;

  const uploaded = await ctx.db.storage
    .from(BUCKET)
    .upload(path, bytes as unknown as ArrayBuffer, { contentType: 'application/pdf' });

  if (uploaded.error) throw new ActionError('The statement could not be stored.');

  // A files row too, so storage has a record in the carrier's own tables like
  // every other document.
  const { error: fileError } = await ctx.db.from('files').insert({
    company_id: ctx.companyId,
    storage_path: path,
    mime: 'application/pdf',
    size_bytes: bytes.byteLength,
    uploaded_by: ctx.userId,
  });

  if (fileError) fail(fileError, 'The statement could not be recorded.');

  const { error: stamped } = await ctx.db
    .from('settlements')
    .update({ statement_path: path })
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId);

  if (stamped) fail(stamped, 'The statement could not be recorded.');

  return path;
}

/**
 * A link to the statement, good for a few minutes.
 *
 * The settlement is read first, through the caller's own client: a driver
 * reaches only their own approved settlements (the policy in
 * 20261130000100_settlements.sql), so a driver can only ever sign a link to
 * their own pay.
 */
export async function statementUrl(ctx: Ctx, settlementId: string): Promise<string> {
  const { data: settlement, error } = await ctx.db
    .from('settlements')
    .select('statement_path')
    .eq('company_id', ctx.companyId)
    .eq('id', settlementId)
    .maybeSingle();

  if (error) fail(error, 'That settlement could not be read.');
  if (settlement === null) throw new ActionError('That settlement is no longer there.');
  if (settlement.statement_path === null) throw new ActionError('That statement is not ready yet.');

  const signed = await ctx.db.storage
    .from(BUCKET)
    .createSignedUrl(settlement.statement_path, 300);

  if (signed.error || signed.data === null) {
    throw new ActionError('That statement could not be opened.');
  }

  return signed.data.signedUrl;
}
