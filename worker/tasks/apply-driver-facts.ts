import type { Task } from 'graphile-worker';
import { COMPLIANCE_KINDS, complianceKindLabel, type ComplianceKind } from '../../src/domain/fleet';
import { isPhotoKind, type PhotoKind } from '../../src/domain/photo';
import { serviceDb } from '../db';

/**
 * Putting what the driver did onto the load.
 *
 * The driver inserted a fact; this is the only thing that turns it into an
 * arrival or a departure on the stop. Doing it here rather than in the phone's
 * request is what makes the offline story work: the fact is already safely
 * recorded, so applying it can be retried, can happen minutes later, and can
 * refuse without the driver losing anything.
 *
 * It sweeps everything pending rather than taking a payload, so one job covers
 * a phone that syncs forty taps at once, and the scheduled run picks up
 * whatever arrived while the worker was down.
 *
 * First fact wins. If a stop already has an arrival — the dispatcher recorded
 * it, or an earlier fact did — the driver's is marked applied and the stamp is
 * left alone. The fact row keeps the driver's own time for ever either way,
 * which is the point of the table.
 */
type Pending = {
  id: string;
  company_id: string;
  driver_id: string;
  load_id: string;
  stop_id: string | null;
  kind: 'arrived' | 'departed' | 'document_captured';
  happened_at: string;
  payload: Record<string, unknown> | null;
};

const BATCH = 500;

async function refuse(fact: Pending, because: string): Promise<void> {
  const { error } = await serviceDb()
    .from('driver_facts')
    .update({ applied_at: new Date().toISOString(), refused: because })
    .eq('company_id', fact.company_id)
    .eq('id', fact.id);

  if (error) throw new Error(`driver_facts refuse: ${error.message}`);
}

async function done(fact: Pending): Promise<void> {
  const { error } = await serviceDb()
    .from('driver_facts')
    .update({ applied_at: new Date().toISOString() })
    .eq('company_id', fact.company_id)
    .eq('id', fact.id);

  if (error) throw new Error(`driver_facts applied: ${error.message}`);
}

/** The user behind a driver row, so the load's history names a person. */
async function userFor(companyId: string, driverId: string): Promise<string | null> {
  const { data, error } = await serviceDb()
    .from('memberships')
    .select('user_id')
    .eq('company_id', companyId)
    .eq('driver_id', driverId)
    .eq('status', 'active')
    .maybeSingle();

  if (error) throw new Error(`memberships: ${error.message}`);
  return data?.user_id ?? null;
}

/**
 * The load moved to somebody else while this phone was offline.
 *
 * The fact is kept and not applied — the new driver's load must not be
 * stamped with the old driver's times — and the dispatcher is told, because
 * they are the only one who knows what should happen to a load two people
 * have worked on.
 */
async function tellTheOffice(fact: Pending, driverName: string, loadNumber: string): Promise<void> {
  const { error } = await serviceDb()
    .from('suggestions')
    .upsert(
      {
        company_id: fact.company_id,
        type: 'driver.fact.refused',
        title: `${driverName} recorded work on #${loadNumber} after it moved`,
        detail:
          'The load was reassigned while their phone was offline, so the times were '
          + 'kept but not put on the load. Open the load to see them.',
        subject_type: 'load',
        subject_id: fact.load_id,
        dedupe_key: `driver.fact.refused:${fact.load_id}:${fact.driver_id}`,
        status: 'open',
        resolved_at: null,
        resolved_by: null,
      },
      { onConflict: 'company_id,dedupe_key' },
    );

  if (error) throw new Error(`suggestions upsert: ${error.message}`);
}

/**
 * Turning a photograph the driver uploaded into the office's records.
 *
 * The driver put the file in storage and recorded a fact saying where it is.
 * They did not create the files row or the documents row, and they never do:
 * those are the carrier's records. Making them here is what sets off the rest
 * — the documents trigger writes a document.uploaded event, and the rules
 * look at the photograph and decide whether anybody needs to do anything.
 *
 * Returns null when it worked, or the words to refuse the fact with.
 */
async function fileTheDocument(fact: Pending): Promise<string | null> {
  const db = serviceDb();
  const payload = fact.payload ?? {};

  const path = typeof payload.path === 'string' ? payload.path : null;
  const kind = typeof payload.documentKind === 'string' ? payload.documentKind : null;
  const sizeBytes = typeof payload.sizeBytes === 'number' ? payload.sizeBytes : 0;
  const subject = payload.subject === 'me' ? 'me' : 'load';

  if (path === null || kind === null) return 'That capture did not say what it was.';
  if (subject === 'load' && !isPhotoKind(kind)) {
    return 'That capture did not say what it was.';
  }
  if (subject === 'me' && !(COMPLIANCE_KINDS as readonly string[]).includes(kind)) {
    return 'That capture did not say what it was.';
  }

  // The phone proposes a path; the storage policy decided whether it could
  // write there, and this checks the same thing again before the office's
  // records point at it.
  if (!path.startsWith(`${fact.company_id}/`)) {
    return 'That file is not in the carrier folder it claims.';
  }

  // A retried job must not file the same photograph twice.
  const { data: already, error: lookError } = await db
    .from('files')
    .select('id')
    .eq('company_id', fact.company_id)
    .eq('storage_path', path)
    .maybeSingle();

  if (lookError) throw new Error(`files: ${lookError.message}`);

  let fileId = already?.id ?? null;

  if (fileId === null) {
    const { data: file, error: fileError } = await db
      .from('files')
      .insert({
        company_id: fact.company_id,
        storage_path: path,
        mime: 'application/pdf',
        size_bytes: sizeBytes,
        uploaded_by: await userFor(fact.company_id, fact.driver_id),
      })
      .select('id')
      .single();

    if (fileError) throw new Error(`files insert: ${fileError.message}`);
    fileId = file.id;
  }

  // The driver's own paperwork: a renewed licence or medical card. It goes on
  // their record with no expiry date, because a driver setting their own
  // expiry would make the whole compliance rule a formality — the office reads
  // the photograph and types the date.
  if (subject === 'me') {
    const { data: already, error: seenError } = await db
      .from('compliance_documents')
      .select('id')
      .eq('company_id', fact.company_id)
      .eq('file_id', fileId)
      .maybeSingle();

    if (seenError) throw new Error(`compliance_documents: ${seenError.message}`);
    if (already !== null) return null;

    const { error: complianceError } = await db.from('compliance_documents').insert({
      company_id: fact.company_id,
      driver_id: fact.driver_id,
      kind: kind as ComplianceKind,
      file_id: fileId,
      note: 'Photographed by the driver',
    });

    if (complianceError) throw new Error(`compliance_documents: ${complianceError.message}`);

    const { data: driver } = await db
      .from('drivers')
      .select('name')
      .eq('company_id', fact.company_id)
      .eq('id', fact.driver_id)
      .maybeSingle();

    // Nobody would ever see it otherwise, and a renewal nobody records is a
    // driver who is still showing as expired next month.
    const { error: cardError } = await db.from('suggestions').upsert(
      {
        company_id: fact.company_id,
        type: 'driver.renewal',
        title: `${driver?.name ?? 'A driver'} sent a new ${complianceKindLabel(kind as ComplianceKind).toLowerCase()}`,
        detail: 'Open their page, check the photograph and put the new expiry date on it.',
        subject_type: 'driver',
        subject_id: fact.driver_id,
        dedupe_key: `driver.renewal:${fact.driver_id}:${kind}`,
        action_name: 'acknowledge',
        status: 'open',
        resolved_at: null,
        resolved_by: null,
      },
      { onConflict: 'company_id,dedupe_key' },
    );

    if (cardError) throw new Error(`suggestions: ${cardError.message}`);
    return null;
  }

  const { data: filed, error: filedError } = await db
    .from('documents')
    .select('id')
    .eq('company_id', fact.company_id)
    .eq('file_id', fileId)
    .maybeSingle();

  if (filedError) throw new Error(`documents: ${filedError.message}`);
  if (filed !== null) return null;

  const { error: documentError } = await db.from('documents').insert({
    company_id: fact.company_id,
    file_id: fileId,
    // Checked above: for a load capture this is one of the photo kinds.
    kind: kind as PhotoKind,
    load_id: fact.load_id,
    stop_id: fact.stop_id,
    uploaded_by: await userFor(fact.company_id, fact.driver_id),
  });

  if (documentError) throw new Error(`documents insert: ${documentError.message}`);

  return null;
}

export const applyDriverFacts: Task = async (_payload, helpers) => {
  const db = serviceDb();

  const { data: facts, error } = await db
    .from('driver_facts')
    .select('id, company_id, driver_id, load_id, stop_id, kind, happened_at, payload')
    .is('applied_at', null)
    .order('happened_at', { ascending: true })
    .limit(BATCH);

  if (error) throw new Error(`driver_facts: ${error.message}`);
  if (facts === null || facts.length === 0) return;

  for (const fact of facts as Pending[]) {
    if (fact.kind === 'document_captured') {
      const filed = await fileTheDocument(fact);
      if (filed === null) await done(fact);
      else await refuse(fact, filed);
      continue;
    }

    if (fact.stop_id === null) {
      await refuse(fact, 'There was no stop on it.');
      continue;
    }

    const { data: load, error: loadError } = await db
      .from('loads')
      .select('load_number, driver_id, status')
      .eq('company_id', fact.company_id)
      .eq('id', fact.load_id)
      .maybeSingle();

    if (loadError) throw new Error(`loads: ${loadError.message}`);
    if (load === null) {
      await refuse(fact, 'That load is no longer there.');
      continue;
    }

    if (load.driver_id !== fact.driver_id) {
      const { data: driver } = await db
        .from('drivers')
        .select('name')
        .eq('company_id', fact.company_id)
        .eq('id', fact.driver_id)
        .maybeSingle();

      await refuse(fact, 'The load was reassigned before this arrived.');
      await tellTheOffice(fact, driver?.name ?? 'A driver', load.load_number);
      continue;
    }

    const column = fact.kind === 'arrived' ? 'arrived_at' : 'departed_at';

    // Only if it is not already stamped: first fact wins, and the update is
    // what fires the stop.arrived / stop.departed trigger, so it must not fire
    // twice for one stop.
    const { data: changed, error: stopError } = await db
      .from('load_stops')
      .update(fact.kind === 'arrived' ? { arrived_at: fact.happened_at } : { departed_at: fact.happened_at })
      .eq('company_id', fact.company_id)
      .eq('id', fact.stop_id)
      .eq('load_id', fact.load_id)
      .is(column, null)
      .select('id');

    if (stopError) throw new Error(`load_stops: ${stopError.message}`);

    if (changed === null || changed.length === 0) {
      // Already recorded by somebody. The fact keeps the driver's own time.
      await done(fact);
      continue;
    }

    const actorId = await userFor(fact.company_id, fact.driver_id);

    const { error: auditError } = await db.from('audit_log').insert({
      company_id: fact.company_id,
      // The driver did this, not the automation. The worker only carried it.
      actor_type: actorId === null ? 'system' : 'user',
      actor_id: actorId,
      action: fact.kind === 'arrived' ? 'stop.arrived' : 'stop.departed',
      subject_type: 'load_stop',
      subject_id: fact.stop_id,
      after: { at: fact.happened_at, from: 'driver app' },
    });

    if (auditError) throw new Error(`audit_log: ${auditError.message}`);

    await done(fact);
    helpers.logger.info(`driver fact ${fact.kind} applied to stop ${fact.stop_id}`);
  }
};
