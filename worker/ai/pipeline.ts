import { createHash } from 'node:crypto';
import {
  checkDraft,
  refusalSentence,
  worthReadingAgain,
  type RateConDraft,
} from '../../src/domain/rate-con';
import type { Json } from '../../src/server/db/database.types';
import { serviceDb } from '../db';
import { documentReader } from './index';
import { recordCost, reserveDocument } from './quota';
import { MODELS, whyUnreadable, type Reading, type Source } from './reader';

/**
 * Turning an uploaded rate confirmation into a draft load.
 *
 * docs/spec/architecture.md, AI document pipeline, in order: the file is
 * stored and hashed, the same file twice costs nothing; the month's quota is
 * checked; the document goes to claude-haiku-5-5; the answer is validated in
 * code; one failure buys one retry on claude-sonnet-5-5, and a second failure
 * means the load is typed in. A document that has no rate, or no stops, is not
 * read again: that is not a misreading, and a better model will not find what
 * is not printed (worthReadingAgain).
 *
 * Nothing here decides what a load is. It produces a draft and says how much
 * of it to believe; a person confirms it on the review screen, which is the
 * only thing that writes a load.
 */
export type DocumentReading = {
  documentId: string;
  /** The draft a person can be shown, or null if there is nothing to show. */
  draft: RateConDraft | null;
  /** Why there is no draft, in words. */
  because: string | null;
  /** True when the draft was invented because this process has no API key. */
  standIn: boolean;
};

const nothing = (documentId: string, because: string | null): DocumentReading => ({
  documentId,
  draft: null,
  because,
  standIn: false,
});

/**
 * Takes the document if it is waiting to be read.
 *
 * A job can run twice — the queue retries, and the event sweep picks up what
 * the worker missed — and a document must not be paid for twice. Claiming the
 * row in one conditional update is what makes that safe. A claim older than
 * ten minutes is taken over: the alternative is a document that says "being
 * read" until somebody notices, and a crashed worker should not cost a carrier
 * a load.
 */
async function claim(companyId: string, documentId: string): Promise<'ours' | 'taken'> {
  const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const { data, error } = await serviceDb()
    .from('documents')
    .update({ extraction_status: 'extracting' })
    .eq('company_id', companyId)
    .eq('id', documentId)
    .or(`extraction_status.eq.uploaded,and(extraction_status.eq.extracting,updated_at.lt.${stale})`)
    .select('id');

  if (error) throw new Error(`documents claim: ${error.message}`);
  return data !== null && data.length > 0 ? 'ours' : 'taken';
}

/** What is already on the row, so a repeated job still produces its card. */
async function stored(companyId: string, documentId: string): Promise<DocumentReading> {
  const { data, error } = await serviceDb()
    .from('documents')
    .select('extraction_status, extracted, extraction_error, extracted_by')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new Error(`documents: ${error.message}`);
  if (data === null) return nothing(documentId, null);

  // A draft that failed its checks is kept on the row for tracing, not for
  // offering: the card for it says it could not be read.
  const draft =
    data.extraction_status === 'needs_review' || data.extraction_status === 'confirmed'
      ? draftIn(data.extracted)
      : null;

  return {
    documentId,
    draft,
    because: draft === null ? data.extraction_error : null,
    standIn: data.extracted_by === 'stand-in',
  };
}

type Stored = { draft?: unknown };

function draftIn(extracted: unknown): RateConDraft | null {
  if (extracted === null || typeof extracted !== 'object') return null;
  const draft = (extracted as Stored).draft;
  return draft === undefined ? null : (draft as RateConDraft);
}

/**
 * The bytes, and the hash of them.
 *
 * The hash is written here rather than at upload because here is the only
 * place that has the bytes: the browser uploads straight to storage and tells
 * the server a path, which is what keeps a client from ever choosing where a
 * file goes. So the second upload of the same rate con is free, not the first.
 */
async function fetchFile(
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
    const { error: hashError } = await db
      .from('files')
      .update({ sha256 })
      .eq('company_id', companyId)
      .eq('id', fileId);
    if (hashError) throw new Error(`files hash: ${hashError.message}`);
  }

  return { source: { bytes, mime: file.mime }, sha256 };
}

/**
 * A reading of these exact bytes that somebody already paid for.
 *
 * Only a usable one is reused. A reading that failed its checks is read again:
 * the same bytes probably fail again, but refusing a document for ever because
 * of one bad answer is the kind of thing a carrier cannot work around.
 */
async function alreadyRead(
  companyId: string,
  documentId: string,
  sha256: string,
): Promise<{ extracted: unknown; by: string | null } | null> {
  const db = serviceDb();

  const { data: files, error } = await db
    .from('files')
    .select('id')
    .eq('company_id', companyId)
    .eq('sha256', sha256);

  if (error) throw new Error(`files by hash: ${error.message}`);
  if (files === null || files.length === 0) return null;

  const { data: earlier, error: docError } = await db
    .from('documents')
    .select('extracted, extracted_by')
    .eq('company_id', companyId)
    .in('file_id', files.map((file) => file.id))
    .neq('id', documentId)
    .in('extraction_status', ['needs_review', 'confirmed'])
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (docError) throw new Error(`documents by hash: ${docError.message}`);
  if (earlier === null || draftIn(earlier.extracted) === null) return null;

  return { extracted: earlier.extracted, by: earlier.extracted_by };
}

async function finish(
  companyId: string,
  documentId: string,
  patch: {
    extraction_status: 'needs_review' | 'failed';
    extracted: unknown;
    extraction_error: string | null;
    extracted_by: string | null;
  },
): Promise<void> {
  const { error } = await serviceDb()
    .from('documents')
    // The one cast in the pipeline: what a reader returned is JSON by
    // construction, and this is where it goes into a jsonb column.
    .update({
      ...patch,
      extracted: patch.extracted as Json,
      extracted_at: new Date().toISOString(),
    })
    .eq('company_id', companyId)
    .eq('id', documentId);

  if (error) throw new Error(`documents finish: ${error.message}`);
}

export async function readDocument(
  companyId: string,
  documentId: string,
  now: Date = new Date(),
): Promise<DocumentReading> {
  if ((await claim(companyId, documentId)) === 'taken') {
    return stored(companyId, documentId);
  }

  const { data: document, error } = await serviceDb()
    .from('documents')
    .select('file_id, kind')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new Error(`documents: ${error.message}`);
  if (document === null) return nothing(documentId, null);

  const file = await fetchFile(companyId, document.file_id);
  if (file === null) {
    const because = 'That file could not be opened, so nothing was read.';
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: null,
      extraction_error: because,
      extracted_by: null,
    });
    return nothing(documentId, because);
  }

  // 1. The same file twice, at no cost.
  const earlier = await alreadyRead(companyId, documentId, file.sha256);
  if (earlier !== null) {
    await finish(companyId, documentId, {
      extraction_status: 'needs_review',
      extracted: earlier.extracted,
      extraction_error: null,
      extracted_by: earlier.by,
    });
    return {
      documentId,
      draft: draftIn(earlier.extracted),
      because: null,
      standIn: earlier.by === 'stand-in',
    };
  }

  // 2. Something a model can be shown at all, before the quota is touched.
  const unreadable = whyUnreadable(file.source);
  if (unreadable !== null) {
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: null,
      extraction_error: unreadable,
      extracted_by: null,
    });
    return nothing(documentId, unreadable);
  }

  // 3. The quota, taken once for the document however many times it is read.
  const reservation = await reserveDocument(companyId, now);
  if (!reservation.ok) {
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: null,
      extraction_error: reservation.because,
      extracted_by: null,
    });
    return nothing(documentId, reservation.because);
  }

  // 4. Read, check, and on a misreading read once more with the better model.
  const reader = documentReader();
  const attempts: Reading[] = [];
  const models: string[] = [];

  for (const model of [MODELS.first, MODELS.retry]) {
    const reading = await reader.read(file.source, model);
    attempts.push(reading);
    models.push(model);
    await recordCost(companyId, now, reading.costMicros);

    // A good reading, or one of a document that simply is not a rate con:
    // either way the dearer model has nothing to add.
    if (reading.ok && !worthReadingAgain(checkDraft(reading.draft))) break;
  }

  const last = attempts[attempts.length - 1]!;
  const by = `${reader.name === 'stand-in' ? 'stand-in' : models.join(' then ')}`;

  if (!last.ok) {
    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: last.raw,
      extraction_error: last.because,
      extracted_by: by,
    });
    return nothing(documentId, last.because);
  }

  const checked = checkDraft(last.draft);

  if (!checked.usable) {
    // The draft is wrong in a way arithmetic can prove, so it is not offered as
    // a load at all. What it said is kept, because the first thing anyone will
    // ask is what it got wrong.
    const because = refusalSentence(checked.problems.map((p) => p.what));

    await finish(companyId, documentId, {
      extraction_status: 'failed',
      extracted: { draft: last.draft, raw: last.raw, problems: checked.problems },
      extraction_error: because,
      extracted_by: by,
    });
    return nothing(documentId, because);
  }

  // What the reader said, and what it means, side by side: the draft is what
  // the screens read, the raw is the traceability the spec asks for.
  await finish(companyId, documentId, {
    extraction_status: 'needs_review',
    extracted: {
      draft: { ...last.draft, uncertain: checked.uncertain },
      raw: last.raw,
      problems: [],
    },
    extraction_error: null,
    extracted_by: by,
  });

  return {
    documentId,
    draft: { ...last.draft, uncertain: checked.uncertain },
    because: null,
    standIn: reader.name === 'stand-in',
  };
}
