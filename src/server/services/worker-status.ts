import { cache } from 'react';
import { workerStatus, type WorkerStatus } from '@/domain/worker-status';
import type { Ctx } from '../context';

/**
 * Whether the worker is running, for the banner above every office screen and
 * for the New load page, which stops waiting on a reader that is not there.
 *
 * A read that fails says "running": a banner that cried wolf every time the
 * database hiccuped would soon be ignored, and then it is no use on the day
 * it is true.
 */
export const getWorkerStatus = cache(async (ctx: Ctx): Promise<WorkerStatus> => {
  const { data, error } = await ctx.db
    .from('worker_heartbeat')
    .select('seen_at')
    .maybeSingle();

  if (error) return { paused: false };
  return workerStatus(data === null ? null : new Date(data.seen_at), new Date());
});
