import { lookAtDocument, type DocumentLook } from '../ai/photos';
import { serviceDb } from '../db';

/**
 * What a photograph the driver sent turns out to be, and where it landed.
 *
 * The look itself costs money, so it happens once per document: two rules
 * care about the answer — one asks for another photograph, the other delivers
 * the load — and worker/tasks/process-event.ts fetches these facts once and
 * hands the same object to both.
 */
export type DocumentPhoto = {
  look: DocumentLook;
  /** The stop it was taken at is the last one on the load. */
  isLastStop: boolean;
  loadStatus: string | null;
  loadNumber: string | null;
  driverName: string | null;
  /** Phase 4c: who to tell, when the photograph has to be taken again. */
  driverId: string | null;
};

export async function documentPhotoFor(
  companyId: string,
  documentId: string,
): Promise<{ photo: DocumentPhoto }> {
  const db0 = serviceDb();
  const { data: row, error: rowError } = await db0
    .from('documents')
    .select('kind')
    .eq('company_id', companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (rowError) throw new Error(`documents: ${rowError.message}`);

  const blank: DocumentPhoto = {
    look: {
      documentId,
      loadId: null,
      stopId: null,
      kind: null,
      verdict: null,
      outcome: null,
      because: null,
      standIn: false,
    },
    isLastStop: false,
    loadStatus: null,
    loadNumber: null,
    driverName: null,
    driverId: null,
  };

  // A rate con is read, not looked at; phase 3b's pipeline has it.
  if (row === null || row.kind === 'rate_con') return { photo: blank };

  const look = await lookAtDocument(companyId, documentId);

  const empty = {
    photo: {
      look,
      isLastStop: false,
      loadStatus: null,
      loadNumber: null,
      driverName: null,
      driverId: null,
    },
  };
  if (look.loadId === null) return empty;

  const db = serviceDb();

  const { data: load, error } = await db
    .from('loads')
    .select('load_number, status, driver_id')
    .eq('company_id', companyId)
    .eq('id', look.loadId)
    .maybeSingle();

  if (error) throw new Error(`loads: ${error.message}`);
  if (load === null) return empty;

  // The last stop by sequence, which is the one a POD belongs to. A photo
  // with no stop on it is not at the last stop, whatever else it is.
  const { data: stops, error: stopsError } = await db
    .from('load_stops')
    .select('id, seq')
    .eq('company_id', companyId)
    .eq('load_id', look.loadId)
    .order('seq', { ascending: false })
    .limit(1);

  if (stopsError) throw new Error(`load_stops: ${stopsError.message}`);

  const { data: driver } = await db
    .from('drivers')
    .select('name')
    .eq('company_id', companyId)
    .eq('id', load.driver_id ?? '')
    .maybeSingle();

  return {
    photo: {
      look,
      isLastStop: look.stopId !== null && stops?.[0]?.id === look.stopId,
      loadStatus: load.status,
      loadNumber: load.load_number,
      driverName: driver?.name ?? null,
      driverId: load.driver_id,
    },
  };
}
