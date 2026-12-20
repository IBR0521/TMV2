import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * Archiving that means it everywhere, restoring, and deleting what was never
 * used (migration 20261220000200).
 *
 * Archived is: gone from every list and picker, unable to sign in (a driver),
 * and still on every load, invoice and pay statement it was ever part of. So a
 * driver, truck or trailer on a load that is still going cannot be archived —
 * the load would be left with somebody nobody can see — and neither can a
 * customer with a load still open.
 */
export const ARCHIVABLE = ['driver', 'truck', 'trailer', 'customer'] as const;
export type Archivable = (typeof ARCHIVABLE)[number];

const TABLE = {
  driver: 'drivers',
  truck: 'trucks',
  trailer: 'trailers',
  customer: 'customers',
} as const;

const ON_LOAD = {
  driver: 'driver_id',
  truck: 'truck_id',
  trailer: 'trailer_id',
  customer: 'customer_id',
} as const;

const WORDS: Record<Archivable, string> = {
  driver: 'That driver',
  truck: 'That truck',
  trailer: 'That trailer',
  customer: 'That customer',
};

/** Refuses to archive something a load that is still going depends on. */
export async function refuseIfOnOpenLoads(ctx: Ctx, kind: Archivable, id: string): Promise<void> {
  const { data, error } = await ctx.db
    .from('loads')
    .select('load_number, status')
    .eq('company_id', ctx.companyId)
    .eq(ON_LOAD[kind], id)
    .not('status', 'in', '(delivered,cancelled)')
    .order('load_number', { ascending: true })
    .limit(4);

  if (error) fail(error, 'The loads could not be checked.');
  if (data.length === 0) return;

  const numbers = data.map((row) => `#${row.load_number}`).join(', ');
  const fix =
    kind === 'customer'
      ? 'Deliver or cancel them first.'
      : 'Unassign them there, or finish those loads, first.';
  throw new ActionError(`${WORDS[kind]} is on a load still going (${numbers}). ${fix}`);
}

export type ArchivedRow = { id: string; name: string; archivedOn: string };

export async function listArchived(ctx: Ctx, kind: Archivable): Promise<ArchivedRow[]> {
  const nameColumn = kind === 'truck' || kind === 'trailer' ? 'unit_number' : 'name';
  const { data, error } = await ctx.db
    .from(TABLE[kind])
    .select(`id, ${nameColumn}, archived_at`)
    .eq('company_id', ctx.companyId)
    .not('archived_at', 'is', null)
    .order('archived_at', { ascending: false });

  if (error) fail(error, 'The archived records could not be read.');

  return (data as unknown as Array<Record<string, string | null>>).map((row) => ({
    id: row.id as string,
    name:
      kind === 'truck'
        ? `Unit ${row.unit_number}`
        : kind === 'trailer'
          ? `Trailer ${row.unit_number}`
          : ((row.name as string | null) ?? ''),
    archivedOn: (row.archived_at as string).slice(0, 10),
  }));
}

/** Back on the lists, and for a driver, able to sign in again (the trigger). */
export async function restore(ctx: Ctx, kind: Archivable, id: string): Promise<void> {
  const { data, error } = await (kind === 'customer'
    ? ctx.db.from('customers').update({ archived_at: null })
    : ctx.db.from(TABLE[kind]).update({ archived_at: null, status: 'active' as const })
  )
    .eq('company_id', ctx.companyId)
    .eq('id', id)
    .not('archived_at', 'is', null)
    .select('id')
    .maybeSingle();

  if (error) fail(error, 'That could not be restored.');
  if (data === null) throw new ActionError(`${WORDS[kind]} is not in the archive.`);

  await audit.record(ctx, { action: `${kind}.restored`, subjectType: kind, subjectId: id });
}

/** Deleting for good, when nothing has ever used it. The database decides. */
export async function deleteUnused(ctx: Ctx, kind: Archivable, id: string): Promise<void> {
  const { error } = await ctx.db.rpc('tm_delete_unused', { p_kind: kind, p_id: id });
  if (error === null) return;

  if (error.code === 'P0001') {
    throw new ActionError(
      `${WORDS[kind]} has history on it — loads, pay or costs — so it stays archived.`,
    );
  }
  if (error.code === '42501') throw new ActionError('Only the owner can delete.');
  fail(error, 'That could not be deleted.');
}
