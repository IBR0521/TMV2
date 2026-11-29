import { factFor, inOrder, stillShows, type DriverLoad, type OutboxItem } from '@/domain/driver';
import { pdfFromJpegs } from '@/domain/pdf';
import {
  addToOutbox,
  countAttempt,
  dropCapture,
  dropFromOutbox,
  markSent,
  readCaptures,
  readOutbox,
  writeLoads,
} from './store';
import { uploadPath, uploadPdf } from './upload';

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

/**
 * The photographs go first, and the facts about them follow.
 *
 * A fact saying "here is the POD, at this path" must never reach the office
 * before the file does, or the worker goes looking for something that is not
 * there. So each capture is built into a PDF, uploaded, and only then turned
 * into a fact in the outbox. A capture that will not upload stays a capture
 * and is tried again next time; nothing is lost and nothing is claimed.
 */
async function sendCaptures(companyId: string): Promise<void> {
  for (const capture of await readCaptures()) {
    if (!capture.ready) continue;

    if (capture.pages.length === 0) {
      await dropCapture(capture.id);
      continue;
    }

    const pdf = pdfFromJpegs(capture.pages);
    if (pdf === null) {
      // Nothing we can do with these pages, and keeping them for ever would
      // leave a badge counting something that will never go.
      await dropCapture(capture.id);
      continue;
    }

    const path = uploadPath(companyId, capture.id);
    if (!(await uploadPdf(path, pdf))) continue;

    await addToOutbox(
      factFor({
        id: capture.id,
        kind: 'document_captured',
        loadId: capture.loadId,
        stopId: capture.stopId,
        at: capture.startedAt,
        payload: {
          path,
          documentKind: capture.kind,
          subject: capture.subject,
          pages: capture.pages.length,
          sizeBytes: pdf.byteLength,
        },
      }),
    );

    await dropCapture(capture.id);
  }
}

export async function sync(companyId: string): Promise<SyncResult> {
  // Anything photographed goes up before the facts that point at it.
  try {
    await sendCaptures(companyId);
  } catch {
    // No signal, most likely. The captures are still on the phone.
  }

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

    const loads = body.loads ?? [];

    // Kept until the office's own copy shows them. The worker applies a fact
    // a moment after it arrives, and a tap that vanishes off the screen in
    // between is a tap the driver makes again.
    const applied = body.applied ?? [];
    const sent = new Set(applied);

    await markSent(applied, new Date().toISOString());

    const waiting = await readOutbox();
    await dropFromOutbox(
      waiting
        .filter((item) => (item.sentAt !== undefined || sent.has(item.id)) && !stillShows(loads, item))
        .map((item) => item.id),
    );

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
