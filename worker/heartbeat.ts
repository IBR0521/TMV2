import { serviceDb } from './db';

/**
 * Telling the website the worker is alive.
 *
 * Once a minute, while the job runner is taking jobs, the worker stamps
 * worker_heartbeat. The office reads it and says "Automatic steps are paused"
 * when the stamp is old (src/domain/worker-status.ts) — so a laptop that went
 * to sleep, or a server that fell over, shows on every screen instead of being
 * found out a document at a time.
 *
 * A failed stamp is logged and nothing else: the worker's job is the queue,
 * and a heartbeat that could stop it would be worse than none.
 */
export const BEAT_EVERY_MS = 60_000;

async function beat(): Promise<void> {
  const { error } = await serviceDb()
    .from('worker_heartbeat')
    .upsert({ id: true, seen_at: new Date().toISOString() });
  if (error) console.error(`worker: heartbeat not written: ${error.message}`);
}

/** Starts beating; the returned function stops it. */
export function startHeartbeat(alive: () => boolean): () => void {
  const tick = () => {
    if (alive()) void beat().catch((error: unknown) => console.error('worker: heartbeat', error));
  };
  tick();
  const timer = setInterval(tick, BEAT_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
