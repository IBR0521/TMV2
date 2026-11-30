import { createHash } from 'node:crypto';
import { judgePhoto, type PhotoKind, type PhotoOutcome, type PhotoVerdict } from '../../src/domain/photo';
import type { Json } from '../../src/server/db/database.types';
import { serviceDb } from '../db';
import { documentReader } from './index';
import { recordCost, reserveDocument } from './quota';
import { MODELS, whyUnreadable, type Source } from './reader';

/**
 * Looking at a photograph the driver sent.
 *
 * The same shape as the rate con pipeline next door, and for the same reasons:
 * claim the document so a repeated job cannot pay for it twice, reuse an
 * earlier look at the same bytes, refuse a file no model can see before the
 * quota is touched, reserve one document, look, decide, store.
 *
 * What differs is the question and the stakes. A rate con that cannot be read
 * costs somebody five minutes of typing. A photograph that cannot be read
 * costs a walk back across a yard, and only if we say so quickly enough — so
 * this runs the cheapest model at the lowest effort, and the decision about
 * what to do with the answer is a pure function in src/domain/photo.ts.
 */
export type DocumentLook = {
  documentId: string;
  loadId: string | null;
  stopId: string | null;
  kind: PhotoKind | null;
  verdict: PhotoVerdict | null;
  outcome: PhotoOutcome | null;
  /** Why there is no verdict, when there is none. */
  because: string | null;
  standIn: boolean;
};

const nothing = (documentId: string, because: string | null): DocumentLook => ({
  documentId,
  loadId: null,
  stopId: null,
  kind: null,
  verdict: null,
  outcome: null,
  because,
  standIn: false,
});

type Stored = { verdict?: unknown; outcome?: unknown };

function storedLook(extracted: unknown): { verdict: PhotoVerdict; outcome: PhotoOutcome } | null {
  if (extracted === null || typeof extracted !== 'object') return null;
  const held = extracted as Stored;
  if (held.verdict === undefined || held.outcome === undefined) return null;
  return { verdict: held.verdict as PhotoVerdict, outcome: held.outcome as PhotoOutcome };
}

/** Shared with the receipt pipeline next door, which fetches the same way. */
export async function fetchDocumentFile(
  companyId: string,
  fileId: string,
): Promise<{ source: Source; sha256: string } | null> {
  const db = serviceDb();

  const { data: file, error } = await db
    .from('files')
    .select('storage_path, mime, sha256')
    .eq('company_id', companyId)
    .eq('id', fileId)
    .maybeSingle();

  if (error) throw new Error(`files: ${error.message}`);
  if (file === null) return null;

  const download = await db.storage.from('documents').download(file.storage_path);
  if (download.error || download.data === null) return null;

  const bytes = Buffer.from(await download.data.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  if (file.sha256 !== sha256) {
    await db.from('files').update({ sha256 }).eq('company_id', companyId).eq('id', fileId);
  }

  return { source: { bytes, mime: file.mime }, sha256 };
}

async function finish(
  companyId: string,
  documentId: string,
  patch: {
    extraction_status: 'needs_review' | 'confirmed' | 'failed';
    extracted: Json;
    extraction_error: string | null;
    extracted_by: string | null;
    retake: string | null;
  },
): Promise<void> {
  const { error } = await serviceDb()
    .from('documents')
    .update({ ...patch, extracted_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', documentId);

  if (error) throw new Error(`documents: ${error.message}`);
}

export async function lookAtDocument(
  companyId: string,
  documentId: string,
  now: Date = new Date(),
): Promise<DocumentLook> {
  const db = serviceDb();

  const { data: document, error } = await db
    .from('documents')
    .select('file_id, kind, load_id, stop_id, extraction_status, extracted, extraction_error, extracted_by')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new Error(`documents: ${error.message}`);
  if (document === null) return nothing(documentId, null);

  const kind = document.kind as PhotoKind;
  const where = { loadId: document.load_id, stopId: document.stop_id, kind };

  // Already looked at: a repeated job gives the same answer rather than
  // paying for a second opinion.
  const already = storedLook(document.extracted);
  if (already !== null) {
    return {
      documentId,
      ...where,
      ...already,
      because: null,
      standIn: document.extracted_by === 'stand-in',
    };
  }

  const { data: claimed, error: claimError } = await db
    .from('documents')
    .update({ extraction_status: 'extracting' })
    .eq('company_id', companyId)
    .eq('id', documentId)
    .eq('extraction_status', 'uploaded')
    .select('id');

  if (claimError) throw new Error(`documents claim: ${claimError.message}`);
  if (claimed === null || claimed.length === 0) {
    return { documentId, ...where, verdict: null, outcome: null, because: null, standIn: false };
  }

  const file = await fetchDocumentFile(companyId, document.file_id);
  if (file === null) {
    const because = 'That file could not be opened.';
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: null,
      extraction_error: because,
      extracted_by: null,
      retake: null,
    });
    return { documentId, ...where, verdict: null, outcome: null, because, standIn: false };
  }

  const unreadable = whyUnreadable(file.source);
  if (unreadable !== null) {
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: null,
      extraction_error: unreadable,
      extracted_by: null,
      retake: null,
    });
    return { documentId, ...where, verdict: null, outcome: null, because: unreadable, standIn: false };
  }

  const reservation = await reserveDocument(companyId, now);
  if (!reservation.ok) {
    // Over quota. The photograph is kept and filed; nobody checked it, which
    // is no worse than how a carrier worked before TruckMates.
    await finish(companyId, documentId, {
      extraction_status: 'needs_review',
      extracted: null,
      extraction_error: reservation.because,
      extracted_by: null,
      retake: null,
    });
    return {
      documentId,
      ...where,
      verdict: null,
      outcome: null,
      because: reservation.because,
      standIn: false,
    };
  }

  const reader = documentReader();
  const look = await reader.look(file.source, MODELS.first, kind);
  await recordCost(companyId, now, look.costMicros);

  if (!look.ok) {
    await finish(companyId, documentId, {
      extraction_status: 'needs_review',
      extracted: null,
      extraction_error: look.because,
      extracted_by: reader.name === 'stand-in' ? 'stand-in' : look.model,
      retake: null,
    });
    return { documentId, ...where, verdict: null, outcome: null, because: look.because, standIn: false };
  }

  const outcome = judgePhoto(look.verdict, kind);

  await finish(companyId, documentId, {
    extraction_status: outcome.retake !== null ? 'failed' : outcome.tellTheOffice !== null ? 'needs_review' : 'confirmed',
    extracted: { verdict: look.verdict, outcome, raw: look.raw } as Json,
    extraction_error: outcome.retake,
    extracted_by: reader.name === 'stand-in' ? 'stand-in' : look.model,
    retake: outcome.retake,
  });

  return {
    documentId,
    ...where,
    verdict: look.verdict,
    outcome,
    because: null,
    standIn: reader.name === 'stand-in',
  };
}
