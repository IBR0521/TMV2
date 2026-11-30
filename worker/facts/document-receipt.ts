import { readReceiptDocument, type DocumentReceipt } from '../ai/receipts';

/**
 * What a photographed receipt turned out to say.
 *
 * The reading costs money, so it happens once per document and the facts are
 * memoised per event like every other fetcher (worker/tasks/process-event.ts).
 */
export async function documentReceiptFor(
  companyId: string,
  documentId: string,
): Promise<{ receipt: DocumentReceipt }> {
  return { receipt: await readReceiptDocument(companyId, documentId) };
}
