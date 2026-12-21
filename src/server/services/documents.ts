import { randomUUID } from 'node:crypto';
import type { ComplianceKind, ComplianceSubject } from '@/domain/fleet';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import { saveComplianceDocument } from './fleet';

/**
 * Uploaded documents: the scan behind a compliance row.
 *
 * The browser never chooses where a file goes. It asks for a place, uploads to
 * the path it is given, and then asks for the row to be made. So a client can
 * only ever write where the server told it to, and the storage policy checks
 * the company folder again on top of that.
 *
 * Supabase's standard upload is used rather than the resumable one: these are
 * a photo of a licence or a scanned registration, a few megabytes at most, and
 * resumable uploads earn their keep in phase 4, where a driver's phone is
 * sending a POD from a yard with one bar of signal.
 */
export const BUCKET = 'documents';
export const MAX_BYTES = 26_214_400;

const ALLOWED_MIME: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
];

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

export type UploadTarget = { path: string };

/**
 * Where to put a file. The name is ours, not theirs: a carrier's own file name
 * can carry anything, and nothing good comes of putting it in a path.
 */
export function requestUpload(ctx: Ctx, mime: string, sizeBytes: number): UploadTarget {
  if (!ALLOWED_MIME.includes(mime)) {
    throw new ActionError('Upload a PDF or a photo.');
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_BYTES) {
    throw new ActionError('That file is larger than 25 MB.');
  }

  return { path: `${ctx.companyId}/${randomUUID()}.${EXTENSIONS[mime] ?? 'bin'}` };
}

/** The path has to be inside this company's folder, whatever was asked for. */
function assertOurs(ctx: Ctx, path: string): void {
  if (!path.startsWith(`${ctx.companyId}/`)) {
    throw new ActionError('That file does not belong to this carrier.');
  }
}

export type AttachInput = {
  path: string;
  mime: string;
  sizeBytes: number;
  subject: ComplianceSubject;
  subjectId: string;
  kind: ComplianceKind;
  expiresOn: string | null;
  note: string | null;
};

/**
 * Record the uploaded file and hang a compliance row off it.
 *
 * The file row first, because the compliance row points at it. If the second
 * write fails the first is removed again, so an upload never leaves a file
 * nothing refers to.
 */
export async function attachDocument(ctx: Ctx, input: AttachInput): Promise<string> {
  assertOurs(ctx, input.path);
  if (!ALLOWED_MIME.includes(input.mime)) throw new ActionError('Upload a PDF or a photo.');

  const { data: file, error } = await ctx.db
    .from('files')
    .insert({
      company_id: ctx.companyId,
      storage_path: input.path,
      mime: input.mime,
      size_bytes: input.sizeBytes,
      uploaded_by: ctx.userId,
    })
    .select('id')
    .single();

  if (error) fail(error, 'That file could not be recorded.');

  try {
    return await saveComplianceDocument(ctx, {
      subject: input.subject,
      subjectId: input.subjectId,
      kind: input.kind,
      expiresOn: input.expiresOn,
      fileId: file.id,
      note: input.note,
    });
  } catch (problem) {
    await ctx.db.from('files').delete().eq('company_id', ctx.companyId).eq('id', file.id);
    await ctx.db.storage.from(BUCKET).remove([input.path]);
    throw problem;
  }
}

/**
 * A link to look at a document, good for a few minutes.
 *
 * Signed through the caller's own client, so the storage policy decides
 * whether there is anything to sign.
 */
export async function viewUrl(ctx: Ctx, fileId: string): Promise<string> {
  const { data: file, error } = await ctx.db
    .from('files')
    .select('storage_path')
    .eq('company_id', ctx.companyId)
    .eq('id', fileId)
    .maybeSingle();

  if (error) fail(error, 'That file could not be read.');
  if (file === null) throw new ActionError('That file is no longer there.');

  const signed = await ctx.db.storage.from(BUCKET).createSignedUrl(file.storage_path, 300);
  if (signed.error || signed.data === null) {
    throw new ActionError('That file could not be opened.');
  }

  return signed.data.signedUrl;
}

/**
 * Remove the stored object and its file row.
 *
 * The compliance row is removed by the caller first; this clears up what it
 * pointed at, so a document taken off the wrong driver does not leave its scan
 * behind.
 */
export async function removeFile(ctx: Ctx, fileId: string): Promise<void> {
  const { data: file, error } = await ctx.db
    .from('files')
    .select('storage_path')
    .eq('company_id', ctx.companyId)
    .eq('id', fileId)
    .maybeSingle();

  if (error) fail(error, 'That file could not be read.');
  if (file === null) return;

  await ctx.db.storage.from(BUCKET).remove([file.storage_path]);

  const { error: rowError } = await ctx.db
    .from('files')
    .delete()
    .eq('company_id', ctx.companyId)
    .eq('id', fileId);

  if (rowError) fail(rowError, 'That file could not be removed.');
}

// ---------------------------------------------------------------------------
// Paperwork on a load, added by the office
// ---------------------------------------------------------------------------

export type LoadPaperKind = 'pod' | 'bol' | 'rate_con' | 'lumper' | 'receipt';

export type LoadPaper = {
  id: string;
  kind: LoadPaperKind;
  fileId: string;
  addedAt: string;
  /** True when the office added it, false when it came from the driver's phone. */
  fromOffice: boolean;
  /** Why it cannot be used, in words, or null when it can. */
  problem: string | null;
  extractionStatus: string;
  retake: string | null;
};

/**
 * What paper a load has, newest first.
 *
 * Whoever sent it: the driver's phone, the rate con the load was made from,
 * or somebody in the office with the broker's emailed POD.
 */
export async function loadPapers(ctx: Ctx, loadId: string): Promise<LoadPaper[]> {
  const { data, error } = await ctx.db
    .from('documents')
    .select('id, kind, file_id, created_at, extraction_status, retake, uploaded_by')
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId)
    .order('created_at', { ascending: false });

  if (error) fail(error, 'The paperwork could not be read.');

  const drivers = await ctx.db
    .from('memberships')
    .select('user_id')
    .eq('company_id', ctx.companyId)
    .eq('role', 'driver');

  if (drivers.error) fail(drivers.error, 'The paperwork could not be read.');
  const driverUsers = new Set(drivers.data.map((row) => row.user_id));

  return data.map((row) => ({
    id: row.id,
    kind: row.kind,
    fileId: row.file_id,
    addedAt: row.created_at,
    fromOffice: row.uploaded_by === null || !driverUsers.has(row.uploaded_by),
    problem:
      row.retake !== null
        ? `Sent back: ${row.retake}`
        : // A rate con the AI could not read is still the broker's document.
          row.extraction_status === 'failed' && row.kind !== 'rate_con'
          ? 'Could not be read'
          : null,
    extractionStatus: row.extraction_status,
    retake: row.retake,
  }));
}

export type AddPaperInput = {
  path: string;
  mime: string;
  sizeBytes: number;
  loadId: string;
  kind: LoadPaperKind;
};

/**
 * Put a POD, BOL or receipt on a load from the office.
 *
 * The broker emailed the POD, the driver handed over a folder, the driver has
 * no app yet: the paper is real and the invoice is waiting on it, and a
 * draft invoice that was "Missing POD" stops saying so the moment it lands.
 *
 * It goes in already confirmed. The photograph check is for a driver at a
 * dock who can still walk back and retake it; a person in the office has the
 * paper in front of them, and a "send it again" notice raised over their
 * upload would land on the driver's phone about a paper he never sent.
 */
export async function addLoadPaper(ctx: Ctx, input: AddPaperInput): Promise<string> {
  assertOurs(ctx, input.path);
  if (!ALLOWED_MIME.includes(input.mime)) throw new ActionError('Upload a PDF or a photo.');

  const { data: load, error: loadError } = await ctx.db
    .from('loads')
    .select('id')
    .eq('company_id', ctx.companyId)
    .eq('id', input.loadId)
    .maybeSingle();

  if (loadError) fail(loadError, 'That load could not be read.');
  if (load === null) throw new ActionError('That load is no longer there.');

  const { data: file, error } = await ctx.db
    .from('files')
    .insert({
      company_id: ctx.companyId,
      storage_path: input.path,
      mime: input.mime,
      size_bytes: input.sizeBytes,
      uploaded_by: ctx.userId,
    })
    .select('id')
    .single();

  if (error) fail(error, 'That file could not be recorded.');

  const { data: document, error: documentError } = await ctx.db
    .from('documents')
    .insert({
      company_id: ctx.companyId,
      file_id: file.id,
      kind: input.kind,
      load_id: input.loadId,
      uploaded_by: ctx.userId,
      extraction_status: 'confirmed',
      extracted_by: 'office',
    })
    .select('id')
    .single();

  if (documentError) {
    // Nothing points at the file, so it does not stay.
    await ctx.db.from('files').delete().eq('company_id', ctx.companyId).eq('id', file.id);
    await ctx.db.storage.from(BUCKET).remove([input.path]);
    fail(documentError, 'That paper could not be recorded.');
  }

  return document.id;
}
