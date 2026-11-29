import { inOrder, type DriverLoad, type OutboxItem } from '@/domain/driver';
import { countAttempt, dropFromOutbox, readOutbox, writeLoads } from './store';

/**
 * Sending what happened, and taking back the latest.
 *
 * One request: the whole outbox goes up in the order the taps happened, and
 * the driver's loads come back as the office has them. A phone on one bar of
 * signal gets one chance, not forty.
 *
 * Nothing is dropped from the outbox until the server has said it has it. A
 * send that fails counts an attempt and leaves everything where it was, so the
 * next time the app opens it tries again.
 */
export type SyncResult =
  | { ok: true; loads: DriverLoad[]; sent: number }
  | { ok: false; because: string };

const ENDPOINT = '/api/driver/sync';

export async function sync(): Promise<SyncResult> {
  const outbox = inOrder(await readOutbox());

  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: outbox.map((item) => ({
          id: item.id,
          kind: item.kind,
          loadId: item.loadId,
          stopId: item.stopId,
          happenedAt: item.happenedAt,
          ...(item.payload === undefined ? {} : { payload: item.payload }),
        })),
      }),
      // A sync is never served from a cache.
      cache: 'no-store',
    });

    if (response.status === 401) {
      return { ok: false, because: 'Sign in again.' };
    }

    if (!response.ok) {
      await countAttempt(outbox.map((item) => item.id));
      return { ok: false, because: 'That could not be sent yet.' };
    }

    const body = (await response.json()) as { applied?: string[]; loads?: DriverLoad[] };

    await dropFromOutbox(body.applied ?? []);
    const loads = body.loads ?? [];
    await writeLoads(loads);

    return { ok: true, loads, sent: outbox.length };
  } catch {
    // No signal. Not a failure worth a word on screen: the badge already says
    // how many are waiting, and the next open will try again.
    await countAttempt(outbox.map((item) => item.id));
    return { ok: false, because: 'No signal.' };
  }
}

export function pendingIds(outbox: readonly OutboxItem[]): string[] {
  return outbox.map((item) => item.id);
}
