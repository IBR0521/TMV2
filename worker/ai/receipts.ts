import { checkReceipt, categoryFor, receiptWords, type CheckedReceipt, type ReceiptDraft } from '../../src/domain/receipt';
import type { Json } from '../../src/server/db/database.types';
import { serviceDb } from '../db';
import { documentReader } from './index';
import { fetchDocumentFile } from './photos';
import { recordCost, reserveDocument } from './quota';
import { MODELS, whyUnreadable } from './reader';

/**
 * Reading a receipt a driver photographed.
 *
 * The same shape as the two pipelines beside it: reuse an earlier reading of
 * the same document, refuse a file no model can see before the quota is
 * touched, reserve one document, read, check, store. What differs is what
 * happens next — nothing. A receipt becomes a card, and a person turns the
 * card into a cost.
 *
 * That is not caution for its own sake. These figures go onto a tax return
 * and into somebody's pay, and a till roll photographed at a pump is the
 * least reliable input in the product.
 */
export type DocumentReceipt = {
  documentId: string;
  loadId: string | null;
  driverId: string | null;
  draft: ReceiptDraft | null;
  checked: CheckedReceipt | null;
  /** What the card should say, in one line. */
  words: string | null;
  /** The category to offer. */
  category: string | null;
  because: string | null;
  standIn: boolean;
};

const nothing = (documentId: string, because: string | null): DocumentReceipt => ({
  documentId,
  loadId: null,
  driverId: null,
  draft: null,
  checked: null,
  words: null,
  category: null,
  because,
  standIn: false,
});

type Stored = { receipt?: unknown; checked?: unknown };

function storedReceipt(extracted: unknown): { draft: ReceiptDraft; checked: CheckedReceipt } | null {
  if (extracted === null || typeof extracted !== 'object') return null;
  const held = extracted as Stored;
  if (held.receipt === undefined || held.checked === undefined) return null;

  return {
    draft: held.receipt as ReceiptDraft,
    checked: held.checked as CheckedReceipt,
  };
}

export async function readReceiptDocument(
  companyId: string,
  documentId: string,
  now: Date = new Date(),
): Promise<DocumentReceipt> {
  const db = serviceDb();
  const today = now.toISOString().slice(0, 10);

  const { data: document, error } = await db
    .from('documents')
    .select('file_id, kind, load_id, extraction_status, extracted, extracted_by, loads(driver_id)')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new Error(`documents: ${error.message}`);
  if (document === null) return nothing(documentId, null);

  // Only a receipt. A lumper ticket is a receipt too, but phase 5b already
  // turns one into a billable line and reading it here as well would offer
  // the carrier the same money twice.
  if (document.kind !== 'receipt') return nothing(documentId, null);

  const where = {
    loadId: document.load_id,
    driverId: document.loads?.driver_id ?? null,
  };

  const already = storedReceipt(document.extracted);
  if (already !== null) {
    return {
      documentId,
      ...where,
      draft: already.draft,
      checked: already.checked,
      words: receiptWords(already.draft, already.checked),
      category: categoryFor(already.draft),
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
  if (claimed === null || claimed.length === 0) return nothing(documentId, null);

  const finish = async (patch: {
    status: 'needs_review' | 'confirmed' | 'failed';
    extracted: Json;
    error: string | null;
    by: string | null;
  }): Promise<void> => {
    const { error: written } = await db
      .from('documents')
      .update({
        extraction_status: patch.status,
        extracted: patch.extracted,
        extraction_error: patch.error,
        extracted_by: patch.by,
        extracted_at: new Date().toISOString(),
      })
      .eq('company_id', companyId)
      .eq('id', documentId);

    if (written) throw new Error(`documents: ${written.message}`);
  };

  const file = await fetchDocumentFile(companyId, document.file_id);
  if (file === null) {
    const because = 'That file could not be opened.';
    await finish({ status: 'failed', extracted: null, error: because, by: null });
    return nothing(documentId, because);
  }

  const unreadable = whyUnreadable(file.source);
  if (unreadable !== null) {
    await finish({ status: 'failed', extracted: null, error: unreadable, by: null });
    return nothing(documentId, unreadable);
  }

  const reservation = await reserveDocument(companyId, now);
  if (!reservation.ok) {
    // Over quota. The receipt is kept and filed; somebody types the figures
    // in, which is how a carrier worked before TruckMates.
    await finish({
      status: 'needs_review',
      extracted: null,
      error: reservation.because,
      by: null,
    });
    return nothing(documentId, reservation.because);
  }

  const reader = documentReader();
  const reading = await reader.readReceipt(file.source, MODELS.first);
  await recordCost(companyId, now, reading.costMicros);

  if (!reading.ok) {
    await finish({
      status: 'needs_review',
      extracted: null,
      error: reading.because,
      by: reader.name === 'stand-in' ? 'stand-in' : reading.model,
    });
    return nothing(documentId, reading.because);
  }

  const checked = checkReceipt(reading.draft, today);

  await finish({
    // Confirmed means the photograph is filed and legible, not that the
    // figures are agreed: that happens when somebody accepts the card.
    status: checked.usable ? 'needs_review' : 'failed',
    extracted: { receipt: reading.draft, checked, raw: reading.raw } as Json,
    error: checked.usable ? null : checked.problems.join(' '),
    by: reader.name === 'stand-in' ? 'stand-in' : reading.model,
  });

  return {
    documentId,
    ...where,
    draft: reading.draft,
    checked,
    words: receiptWords(reading.draft, checked),
    category: categoryFor(reading.draft),
    because: checked.usable ? null : checked.problems.join(' '),
    standIn: reader.name === 'stand-in',
  };
}
