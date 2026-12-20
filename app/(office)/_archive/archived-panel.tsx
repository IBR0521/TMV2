import { Panel, PanelHeader } from '@/ui';
import type { Ctx } from '@/server/context';
import { listArchived, type Archivable } from '@/server/services/archive';
import { ArchivedList } from './archived-list';

const TITLE: Record<Archivable, string> = {
  driver: 'Archived drivers',
  truck: 'Archived trucks',
  trailer: 'Archived trailers',
  customer: 'Archived customers',
};

/**
 * The bottom of a list page: what was archived from it, with Restore, and
 * Delete for the owner. Not shown at all until something has been archived.
 */
export async function ArchivedPanel({ ctx, kind }: { ctx: Ctx; kind: Archivable }) {
  const rows = await listArchived(ctx, kind);
  if (rows.length === 0) return null;

  return (
    <Panel label={TITLE[kind]}>
      <PanelHeader title={TITLE[kind]} count={rows.length} />
      <ArchivedList kind={kind} rows={rows} canDelete={ctx.role === 'owner'} />
    </Panel>
  );
}
