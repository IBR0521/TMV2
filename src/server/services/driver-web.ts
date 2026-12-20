import {
  factFor,
  nextStop,
  stopAction,
  withFact,
  type DriverLoad,
  type FactKind,
} from '@/domain/driver';
import { COMPLIANCE_KINDS, type ComplianceKind } from '@/domain/fleet';
import { isPhotoKind, photoKindLabel, type PhotoKind } from '@/domain/photo';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { myLoads, recordFacts, type DriverCtx } from './driver';

/**
 * The driver's pages on the website (Today, Loads, Pay, Settings).
 *
 * The same two things the phone app does — read my loads, record what I did —
 * through the same service and the same driver_facts table, so the office
 * cannot tell a tap on the website from a tap in the app and nothing in the
 * worker had to change. What the website adds is only what a page needs and a
 * phone keeps for itself: the taps the worker has not put on the load yet, and
 * the papers already sent.
 */
export type MyLoads = {
  loads: DriverLoad[];
  /** Taps and papers the office has not taken in yet. */
  waiting: number;
};

/**
 * My loads, with what I recorded a moment ago already showing.
 *
 * The worker puts an arrival on the stop a second or two after it is written.
 * The phone covers that gap from its outbox; a page covers it from the facts
 * themselves, so pressing "I've arrived" never looks as though nothing happened.
 */
export async function myLoadsNow(ctx: DriverCtx): Promise<MyLoads> {
  const [loads, facts] = await Promise.all([
    myLoads(ctx),
    ctx.db
      .from('driver_facts')
      .select('id, kind, load_id, stop_id, happened_at')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', ctx.driverId)
      .is('applied_at', null)
      .is('refused', null)
      .order('happened_at', { ascending: true }),
  ]);

  if (facts.error) fail(facts.error, 'Your loads could not be read.');

  const items = facts.data.map((row) =>
    factFor({ id: row.id, kind: row.kind, loadId: row.load_id, stopId: row.stop_id, at: row.happened_at }),
  );

  return {
    loads: loads.map((load) => items.reduce((carried, item) => withFact(carried, item), load)),
    waiting: items.length,
  };
}

/** Newest first, by the first appointment on the load. */
export function newestFirst(loads: readonly DriverLoad[]): DriverLoad[] {
  const first = (load: DriverLoad) =>
    [...load.stops].sort((a, b) => a.seq - b.seq)[0]?.apptStart ?? '';
  return [...loads].sort((a, b) => (first(a) < first(b) ? 1 : first(a) > first(b) ? -1 : 0));
}

// ---------------------------------------------------------------------------
// Papers on a load
// ---------------------------------------------------------------------------
export type MyPaper = {
  id: string;
  kind: PhotoKind;
  label: string;
  /** When it was sent: the document's creation, or the tap still waiting. */
  sentAt: string;
  /** The office could not use it, and what is wrong with it. */
  retake: string | null;
  /** Sent, and the office has not filed it yet. */
  waiting: boolean;
};

/**
 * The papers on these loads, as the driver may see them.
 *
 * Photo kinds only. The rate confirmation is on the load too and a driver's
 * policy can read that row, but the approved driver screens show no rate and
 * neither does the website.
 */
export async function papersOn(
  ctx: DriverCtx,
  loadIds: readonly string[],
): Promise<Map<string, MyPaper[]>> {
  const byLoad = new Map<string, MyPaper[]>(loadIds.map((id) => [id, []]));
  if (loadIds.length === 0) return byLoad;

  const [filed, sent] = await Promise.all([
    ctx.db
      .from('documents')
      .select('id, kind, load_id, created_at, retake')
      .eq('company_id', ctx.companyId)
      .in('load_id', [...loadIds])
      .order('created_at', { ascending: true }),
    ctx.db
      .from('driver_facts')
      .select('id, load_id, happened_at, payload')
      .eq('company_id', ctx.companyId)
      .eq('driver_id', ctx.driverId)
      .eq('kind', 'document_captured')
      .is('applied_at', null)
      .is('refused', null)
      .in('load_id', [...loadIds]),
  ]);

  if (filed.error) fail(filed.error, 'Your papers could not be read.');
  if (sent.error) fail(sent.error, 'Your papers could not be read.');

  for (const row of filed.data) {
    if (row.load_id === null || !isPhotoKind(row.kind)) continue;
    byLoad.get(row.load_id)?.push({
      id: row.id,
      kind: row.kind,
      label: photoKindLabel(row.kind),
      sentAt: row.created_at,
      retake: row.retake,
      waiting: false,
    });
  }

  for (const row of sent.data) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const kind = typeof payload.documentKind === 'string' ? payload.documentKind : '';
    if (row.load_id === null || !isPhotoKind(kind)) continue;
    byLoad.get(row.load_id)?.push({
      id: row.id,
      kind,
      label: photoKindLabel(kind),
      sentAt: row.happened_at,
      retake: null,
      waiting: true,
    });
  }

  return byLoad;
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------
/**
 * "I've arrived" or "Loaded and leaving", pressed on the website.
 *
 * Only the next thing on the next stop, the same rule as the app's one big
 * button (src/domain/driver.ts). A page left open overnight must not let a
 * driver depart a stop they never arrived at.
 */
export async function recordStop(
  ctx: DriverCtx,
  input: { loadId: string; stopId: string; kind: Extract<FactKind, 'arrived' | 'departed'> },
  now: Date,
): Promise<void> {
  const { loads } = await myLoadsNow(ctx);
  const load = loads.find((entry) => entry.id === input.loadId);
  if (load === undefined) throw new ActionError('That load is not yours, or not on the road.');

  const stop = nextStop(load);
  const next = stopAction(stop);
  const expected = next.kind === 'arrive' ? 'arrived' : next.kind === 'depart' ? 'departed' : null;

  if (stop === null || stop.id !== input.stopId || expected !== input.kind) {
    throw new ActionError('That stop has moved on. The page shows where it is now.');
  }

  await recordFacts(ctx, [
    {
      id: crypto.randomUUID(),
      kind: input.kind,
      loadId: load.id,
      stopId: stop.id,
      happenedAt: now.toISOString(),
    },
  ]);
}

export type PaperInput = {
  /** Made in the browser, and the name of the file it uploaded. */
  id: string;
  sizeBytes: number;
  pages: number;
} & (
  | { subject: 'load'; loadId: string; stopId: string | null; kind: PhotoKind }
  | { subject: 'me'; kind: ComplianceKind }
);

/** Where the browser puts a paper: the app's own folder and name (src/driver/upload.ts). */
export function paperPath(companyId: string, id: string): string {
  return `${companyId}/${id}.pdf`;
}

/**
 * A paper the browser has already uploaded, handed to the office.
 *
 * Exactly the fact the phone records after its own upload, so the worker files
 * it the same way: a BOL onto the load, a renewal onto the driver's record for
 * the office to date.
 */
export async function sendPaper(ctx: DriverCtx, input: PaperInput, now: Date): Promise<void> {
  if (input.subject === 'load') {
    const { loads } = await myLoadsNow(ctx);
    const load = loads.find((entry) => entry.id === input.loadId);
    if (load === undefined) throw new ActionError('That load is not yours.');
    if (input.stopId !== null && !load.stops.some((stop) => stop.id === input.stopId)) {
      throw new ActionError('That stop is not on this load.');
    }
  } else if (!(COMPLIANCE_KINDS as readonly string[]).includes(input.kind)) {
    throw new ActionError('Say what the paper is.');
  }

  await recordFacts(ctx, [
    {
      id: input.id,
      kind: 'document_captured',
      loadId: input.subject === 'load' ? input.loadId : null,
      stopId: input.subject === 'load' ? input.stopId : null,
      happenedAt: now.toISOString(),
      payload: {
        path: paperPath(ctx.companyId, input.id),
        documentKind: input.kind,
        subject: input.subject,
        pages: input.pages,
        sizeBytes: input.sizeBytes,
      },
    },
  ]);
}
