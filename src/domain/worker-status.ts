/**
 * Whether the automatic half of TruckMates is running, from when the worker
 * last said so (worker/heartbeat.ts stamps it every minute).
 *
 * Three minutes, so one slow minute or a restart is not news, and a laptop
 * that went to sleep or a server that fell over is on screen before anybody
 * has waited long on a document.
 */
export const PAUSED_AFTER_MS = 3 * 60_000;

export type WorkerStatus =
  | { paused: false }
  /** `since` is words for a sentence, or null when it has never run. */
  | { paused: true; since: string | null };

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function workerStatus(seenAt: Date | null, now: Date): WorkerStatus {
  if (seenAt === null) return { paused: true, since: null };
  const gone = now.getTime() - seenAt.getTime();
  if (gone < PAUSED_AFTER_MS) return { paused: false };

  const minutes = Math.floor(gone / 60_000);
  if (minutes < 60) return { paused: true, since: plural(minutes, 'minute') };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { paused: true, since: plural(hours, 'hour') };
  return { paused: true, since: plural(Math.floor(hours / 24), 'day') };
}

/** The banner's sentence. */
export function pausedWords(status: { since: string | null }): string {
  const when =
    status.since === null ? 'Nothing has run by itself yet.' : `Nothing has run by itself for ${status.since}.`;
  return `${when} Documents are not being read, and invoices, pay weeks and reminders wait until it is back. Loads can still be typed in.`;
}
