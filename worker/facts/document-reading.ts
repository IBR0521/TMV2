import { readDocument, type DocumentReading } from '../ai/pipeline';
import { serviceDb } from '../db';

/**
 * What an uploaded document says.
 *
 * The other fact fetchers run a query; this one runs the whole AI pipeline,
 * which is deliberate. A rule is a pure function — event in, actions out — so
 * the reading cannot happen inside it, and it must not happen before the rule
 * is known to be on: a carrier who sets this rule to "off" in Settings has said
 * they do not want their documents read, and the mode is checked in
 * worker/tasks/process-event.ts before a fact is ever fetched. So "off" here
 * means no model is called and nothing is billed, which is the only honest
 * meaning of off.
 */
export async function documentReadingFor(
  companyId: string,
  documentId: string,
): Promise<{ reading: DocumentReading }> {
  // Every kind of document fires document.uploaded from phase 4b. Reading one
  // as a rate con costs a model call, so the kind is checked before anything
  // is spent.
  const { data, error } = await serviceDb()
    .from('documents')
    .select('kind')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new Error(`documents: ${error.message}`);

  if (data?.kind !== 'rate_con') {
    return { reading: { documentId, draft: null, because: null, standIn: false } };
  }

  return { reading: await readDocument(companyId, documentId) };
}
