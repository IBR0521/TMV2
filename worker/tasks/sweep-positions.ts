import type { Task } from 'graphile-worker';
import { POSITION_DAYS, positionCutoff } from '../../src/domain/retention';

/**
 * Deletes truck locations older than 30 days, as the privacy page promises.
 *
 * The one job that is not narrowed to a company: the rule is the same age for
 * every carrier, archived ones included. It goes through drivers so that each
 * delete reads the (company_id, driver_id, at) index instead of the table.
 *
 * Arrival and departure times are on the stops and are not touched; only the
 * trail between them goes.
 *
 * SQL on the queue's own connection, because a delete through the API has to
 * list its rows and a carrier's day can be 15,000 of them.
 */
type Query = (text: string, values: unknown[]) => Promise<{ rowCount: number | null }>;

export async function deleteOldPositions(query: Query, now: Date): Promise<number> {
  const { rowCount } = await query(
    `delete from public.driver_positions p
      using public.drivers d
      where p.company_id = d.company_id
        and p.driver_id = d.id
        and p.at < $1`,
    [positionCutoff(now).toISOString()],
  );
  return rowCount ?? 0;
}

export const sweepPositions: Task = async (_payload, helpers) => {
  const gone = await deleteOldPositions((text, values) => helpers.query(text, values), new Date());
  if (gone > 0) helpers.logger.info(`deleted ${gone} location(s) older than ${POSITION_DAYS} days`);
};
