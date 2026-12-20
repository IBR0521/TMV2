import { randomUUID } from 'node:crypto';
import {
  checkDraft,
  draftRateCents,
  isWholeDay,
  matchCustomer,
  matchFacility,
  normalizeMc,
  type DraftStop,
  type RateConDraft,
} from '@/domain/rate-con';
import type { Json } from '../db/database.types';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';
import { getCompany } from './companies';
import { listCustomers, saveCustomer } from './customers';
import { BUCKET } from './documents';
import { listFacilities, saveFacility } from './facilities';
import { zoneForState } from '@/domain/facilities';
import { moveLoad, saveCharge, saveLoad, saveStop } from './loads';
import { clearCardFor } from './suggestions';

/**
 * A rate confirmation, from the file to the load.
 *
 * docs/spec/screens.md, row 3: "Drop a rate con for an AI draft, or type it
 * in." This is the first half. The worker reads the document (worker/ai) and
 * leaves a draft on the row; everything here is about showing that draft to a
 * person and writing what they confirm.
 *
 * Nothing in this file trusts the draft. It is one model's claim about a
 * scanned page: the office sees every field, the ones nobody is sure of are
 * marked, and the load is written by the same services the manual screens use,
 * with the clicking user's ctx — so a load that came off a rate con is
 * indistinguishable, in the database, from one that was typed.
 */
const ALLOWED_MIME: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export type StartInput = { path: string; mime: string; sizeBytes: number };

/**
 * Record the uploaded file and the document on top of it.
 *
 * The insert is what starts everything: a database trigger writes the
 * document.uploaded event and queues the worker job in the same transaction
 * (CLAUDE.md rule 4), so by the time this returns the reading is already on
 * its way.
 */
export async function startRateCon(ctx: Ctx, input: StartInput): Promise<string> {
  if (!input.path.startsWith(`${ctx.companyId}/`)) {
    throw new ActionError('That file does not belong to this carrier.');
  }
  if (!ALLOWED_MIME.includes(input.mime)) {
    throw new ActionError('Upload a PDF or a photo of the rate con.');
  }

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
      kind: 'rate_con',
      uploaded_by: ctx.userId,
    })
    .select('id')
    .single();

  if (documentError) {
    // Nothing points at the file, so it does not stay.
    await ctx.db.from('files').delete().eq('company_id', ctx.companyId).eq('id', file.id);
    await ctx.db.storage.from(BUCKET).remove([input.path]);
    fail(documentError, 'That rate con could not be recorded.');
  }

  return document.id;
}

/** Where to put the file. The server names it; a client never chooses a path. */
export function uploadPath(ctx: Ctx, mime: string): string {
  const extension = mime === 'application/pdf' ? 'pdf' : mime.replace('image/', '');
  return `${ctx.companyId}/${randomUUID()}.${extension}`;
}

// ---------------------------------------------------------------------------
// Showing the draft
// ---------------------------------------------------------------------------
export type StopChoice = {
  stop: DraftStop;
  /** The facility this stop is already on record as, if it is. */
  facilityId: string | null;
};

export type DraftView = {
  documentId: string;
  status: 'uploaded' | 'extracting' | 'needs_review' | 'confirmed' | 'failed';
  draft: RateConDraft | null;
  /** Why there is no draft, in the words the worker left. */
  problem: string | null;
  /**
   * What the model read, when the checks refused it. Shown, never saved: it
   * is the difference between "the AI failed" and "the AI read your document
   * and it is not a rate confirmation".
   */
  refused: RateConDraft | null;
  /** True when no reading key is set up and the draft was invented. */
  standIn: boolean;
  /** Set once the load has been made, so the screen can point at it. */
  loadId: string | null;
  /**
   * How long it has sat in its current status, in seconds. A document still
   * "uploaded" a minute on means nothing is reading documents at all; the
   * screen says so instead of waiting for ever.
   */
  waitingSeconds: number;
  customers: { id: string; name: string }[];
  facilities: { id: string; name: string }[];
  matchedCustomerId: string | null;
  stops: StopChoice[];
  /** A load already carrying this broker reference: the same rate con twice. */
  duplicate: { loadId: string; loadNumber: string } | null;
};

type StoredExtraction = { draft?: unknown };

function draftIn(extracted: unknown): RateConDraft | null {
  if (extracted === null || typeof extracted !== 'object') return null;
  const draft = (extracted as StoredExtraction).draft;
  return draft === undefined ? null : (draft as RateConDraft);
}

export async function getRateCon(ctx: Ctx, documentId: string): Promise<DraftView | null> {
  const { data: document, error } = await ctx.db
    .from('documents')
    .select('id, kind, extraction_status, extracted, extraction_error, extracted_by, load_id, updated_at')
    .eq('company_id', ctx.companyId)
    .eq('id', documentId)
    .maybeSingle();

  if (error) fail(error, 'That rate con could not be read.');
  if (document === null || document.kind !== 'rate_con') return null;

  // Only a reading that passed its checks is offered for review. A reading
  // that failed them is still on the row — the first thing anyone asks is what
  // it got wrong — but it is evidence, not a draft, and a screen that showed it
  // with a Save button would undo the entire point of validating in code.
  const draft =
    document.extraction_status === 'needs_review' || document.extraction_status === 'confirmed'
      ? draftIn(document.extracted)
      : null;

  /*
   * The refused reading, to show rather than to save.
   *
   * Not offering a failed reading for review was right. Hiding it was not,
   * and the two got conflated: the screen said "the reading does not hold up"
   * over an empty form, and everything the model had found went in the bin as
   * far as the person at the desk could tell.
   *
   * What that cost, the first time it happened on the live site: seven Costco
   * stores, with street addresses, ZIPs and appointment windows, read
   * correctly out of a scanned manifest by two models in succession and
   * charged for — and the owner was looking at a blank form wondering whether
   * the AI worked at all. It did. He just could not see it.
   *
   * So it comes back as evidence, which is what the comment above already
   * called it. Read-only, no Save, problems named against it. A person can
   * then do the one thing they could not do before: look at what was read and
   * decide whether to type it in or fix the document.
   */
  const refused = draft === null ? draftIn(document.extracted) : null;

  const base: DraftView = {
    documentId: document.id,
    status: document.extraction_status,
    draft,
    problem: document.extraction_error,
    refused,
    standIn: document.extracted_by === 'stand-in',
    loadId: document.load_id,
    waitingSeconds: Math.max(0, Math.round((Date.now() - Date.parse(document.updated_at)) / 1000)),
    customers: [],
    facilities: [],
    matchedCustomerId: null,
    stops: [],
    duplicate: null,
  };

  if (draft === null) {
    // A refused reading still knows some of what the form asks for. The
    // broker, their reference and the miles are often right even when the
    // thing was thrown out for having no rate on it, and retyping them off a
    // panel two inches further up the same page is not work anybody should
    // be doing.
    if (refused === null) return base;

    const customers = await listCustomers(ctx);
    return {
      ...base,
      customers: customers.map((customer) => ({ id: customer.id, name: customer.name })),
      matchedCustomerId: matchCustomer(
        refused,
        customers.map((customer) => ({
          id: customer.id,
          name: customer.name,
          mcNumber: customer.mcNumber,
        })),
      ),
    };
  }

  const [customers, facilities] = await Promise.all([listCustomers(ctx), listFacilities(ctx)]);

  const known = customers.map((customer) => ({
    id: customer.id,
    name: customer.name,
    mcNumber: customer.mcNumber,
  }));
  const docks = facilities.map((facility) => ({
    id: facility.id,
    name: facility.name,
    address: facility.address,
  }));

  return {
    ...base,
    customers: customers.map((customer) => ({ id: customer.id, name: customer.name })),
    facilities: facilities.map((facility) => ({ id: facility.id, name: facility.name })),
    matchedCustomerId: matchCustomer(draft, known),
    stops: draft.stops.map((stop) => ({ stop, facilityId: matchFacility(stop, docks) })),
    duplicate: await duplicateOf(ctx, draft.brokerRef, document.id),
  };
}

/**
 * The same rate con, already a load.
 *
 * A broker sends the rate con, then sends it again with a correction, and the
 * office uploads both. Two loads for one job is the kind of mistake that is
 * found at invoicing, so the reference is checked here and the screen says so
 * before anybody presses the button.
 */
async function duplicateOf(
  ctx: Ctx,
  brokerRef: string | null,
  documentId: string,
): Promise<{ loadId: string; loadNumber: string } | null> {
  if (brokerRef === null || brokerRef.trim() === '') return null;

  const { data, error } = await ctx.db
    .from('loads')
    .select('id, load_number')
    .eq('company_id', ctx.companyId)
    .eq('broker_ref', brokerRef.trim())
    .neq('status', 'cancelled')
    .limit(1)
    .maybeSingle();

  if (error) fail(error, 'The loads could not be checked for a duplicate.');
  if (data === null) return null;

  // A document that already made its own load is not a duplicate of itself.
  const { data: mine } = await ctx.db
    .from('documents')
    .select('id')
    .eq('company_id', ctx.companyId)
    .eq('id', documentId)
    .eq('load_id', data.id)
    .maybeSingle();

  return mine === null ? { loadId: data.id, loadNumber: data.load_number } : null;
}

// ---------------------------------------------------------------------------
// Writing the load
// ---------------------------------------------------------------------------
export type ConfirmStop = {
  /** An existing facility, or null to create one from what the document says. */
  facilityId: string | null;
  /** Only read when a facility is being created: the dock's own zone. */
  timezone: string;
  apptStart: string | null;
  apptEnd: string | null;
  reference: string | null;
};

export type ConfirmInput = {
  documentId: string;
  customerId: string | null;
  brokerRef: string | null;
  totalMiles: number | null;
  stops: ConfirmStop[];
};

/**
 * What the person changed. Kept so a field the reader always gets wrong can be
 * found later instead of guessed at (docs/spec/architecture.md, step 6).
 */
function correctionsIn(draft: RateConDraft, input: ConfirmInput): Record<string, Json> {
  const changes: Record<string, Json> = {};

  const note = (field: string, from: string | number | null, to: string | number | null) => {
    if ((from ?? null) !== (to ?? null)) changes[field] = { from: from ?? null, to: to ?? null };
  };

  note('brokerRef', draft.brokerRef, input.brokerRef);
  note('totalMiles', draft.totalMiles, input.totalMiles);

  for (const [index, stop] of input.stops.entries()) {
    const read = draft.stops[index];
    if (read === undefined) continue;
    note(`stops.${index}.apptStart`, read.apptStart, stop.apptStart);
    note(`stops.${index}.apptEnd`, read.apptEnd, stop.apptEnd);
    note(`stops.${index}.reference`, read.reference, stop.reference);
  }

  return changes;
}

/** The dock as the document describes it, on one line, as facilities store it. */
function addressOf(stop: DraftStop): string {
  const place = [stop.city, stop.state].filter((part) => part !== null).join(', ');
  const line = [stop.address, place, stop.zip].filter((part) => part !== null && part !== '');
  return line.join(' ').trim();
}

export async function createLoadFromDraft(ctx: Ctx, input: ConfirmInput): Promise<string> {
  const view = await getRateCon(ctx, input.documentId);
  if (view === null) throw new ActionError('That rate con is no longer there.');
  if (view.loadId !== null) throw new ActionError('That rate con is already a load.');

  const draft = view.draft;
  if (draft === null) {
    throw new ActionError('There is no reading of that document to confirm.');
  }
  if (input.stops.length !== draft.stops.length) {
    throw new ActionError('The stops do not match the document. Open it again.');
  }

  // The checks run once more here, on the server, because the browser's copy of
  // the draft is not what we believe: a draft that failed arithmetic must not
  // become a load whatever is posted.
  const checked = checkDraft(draft);
  if (!checked.usable) {
    throw new ActionError(`That reading does not hold up: ${checked.problems[0]?.what ?? 'it is wrong'}.`);
  }

  // The broker. Creating one from the document is a choice the office made on
  // the screen, so it is made with their ctx like any other customer.
  let customerId = input.customerId;
  if (customerId === null && draft.brokerName !== null) {
    customerId = await saveCustomer(ctx, {
      name: draft.brokerName,
      type: 'broker',
      mcNumber: normalizeMc(draft.brokerMcNumber),
      billingEmail: null,
      // The carrier's own default answers for them until somebody types this
      // broker's real terms on the customer screen.
      paymentTermsDays: null,
      sendMode: 'email',
    });
  }

  const loadId = await saveLoad(ctx, {
    customerId,
    brokerRef: input.brokerRef,
    totalMiles: input.totalMiles,
    emptyMiles: null,
    notes: null,
  });

  for (const [index, stop] of input.stops.entries()) {
    const read = draft.stops[index]!;

    let facilityId = stop.facilityId;
    if (facilityId === null && read.name !== null) {
      facilityId = await saveFacility(ctx, {
        name: read.name,
        address: addressOf(read),
        timezone: stop.timezone,
        detentionFreeMinutes: 120,
        notes: null,
      });
    }

    await saveStop(ctx, {
      loadId,
      seq: index + 1,
      type: read.type,
      facilityId,
      apptStart: stop.apptStart,
      apptEnd: stop.apptEnd,
      reference: stop.reference,
      notes: null,
    });
  }

  // The money, as the document printed it. The lines were checked against the
  // total before the draft was ever offered, so they go on as they are; a
  // document with one figure and no breakdown becomes one linehaul line.
  const charges =
    draft.charges.length > 0
      ? draft.charges
      : [{ kind: 'linehaul' as const, description: null, amountCents: draft.totalRateCents ?? 0 }];

  for (const charge of charges) {
    await saveCharge(ctx, {
      loadId,
      kind: charge.kind,
      description: charge.description,
      amountCents: charge.amountCents,
      billCustomer: true,
      payDriver: false,
    });
  }

  // A rate con is a booking: the broker has committed the freight to us. So the
  // load goes on as booked, which is what asks the worker for a driver.
  await moveLoad(ctx, loadId, 'booked');

  const corrections = correctionsIn(draft, input);

  const { error } = await ctx.db
    .from('documents')
    .update({
      extraction_status: 'confirmed',
      load_id: loadId,
      corrections,
    })
    .eq('company_id', ctx.companyId)
    .eq('id', input.documentId);

  if (error) fail(error, 'The rate con could not be marked as done.');

  await clearCardFor(ctx, `document.uploaded:${input.documentId}`);

  await audit.record(ctx, {
    action: 'load.created_from_rate_con',
    subjectType: 'load',
    subjectId: loadId,
    before: { documentId: input.documentId, read: draft.uncertain },
    after: { corrections },
  });

  return loadId;
}

/**
 * A reading that was refused, for a load that was typed in from it.
 *
 * The stops are the part worth keeping. A manifest or a rate con that failed
 * its checks still usually named every dock correctly, and the person now
 * adding those stops by hand is doing it from memory or from the paper on
 * their desk — with the reading sitting in the database two clicks away.
 *
 * So the load page shows it beside the stops panel while there are no stops
 * to show. It disappears once the load has them, because by then it is just
 * clutter over work already done.
 */
export async function refusedReadingFor(
  ctx: Ctx,
  loadId: string,
): Promise<RateConDraft | null> {
  const { data, error } = await ctx.db
    .from('documents')
    .select('extracted, extraction_status')
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId)
    .eq('extraction_status', 'failed')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error !== null || data === null) return null;
  return draftIn(data.extracted);
}

/**
 * Turning a refused reading into the stops it found.
 *
 * This was the hole. The reading was shown on the load, correct, seven docks
 * with addresses and appointment windows — and the only way to use it was to
 * type all seven in again from a table two inches up the screen. "Here is the
 * answer, now copy it out" is not a feature.
 *
 * It was left out on purpose, and the purpose was wrong. The worry was that a
 * button here would undo the checks that refused the reading, but those checks
 * are about *money and booking*: no pickup, no rate. Stops are neither. This
 * writes a draft load's stops and touches no charge, no status and no
 * customer, so nothing it does can invoice anybody or put a truck on the road.
 * What is still missing is still missing, and the load still cannot be booked
 * until a person supplies it.
 *
 * Facilities are matched against the ones on record by name and street number
 * (the same matcher the confirmed path uses) and created from the document
 * when there is no match, with the zone read off the state. A dock created
 * this way is a guess nobody has checked, which is why every one of them is
 * editable and why the screen says where they came from.
 */
export async function useTheReading(
  ctx: Ctx,
  loadId: string,
): Promise<{ stops: number; filled: string[] }> {
  const reading = await refusedReadingFor(ctx, loadId);
  if (reading === null) throw new ActionError('There is no reading on this load to use.');

  const { count: already, error: countError } = await ctx.db
    .from('load_stops')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId);

  if (countError) fail(countError, 'The stops on this load could not be read.');

  // Only onto an empty load. Two clicks would otherwise mean fourteen docks,
  // and the button sits on screen for as long as the panel does.
  if ((already ?? 0) > 0) throw new ActionError('This load already has stops.');

  const [facilities, company] = await Promise.all([listFacilities(ctx), getCompany(ctx)]);
  const docks = facilities.map((facility) => ({
    id: facility.id,
    name: facility.name,
    address: facility.address,
  }));

  let made = 0;

  for (const [index, stop] of reading.stops.entries()) {
    let facilityId = matchFacility(stop, docks);

    if (facilityId === null && stop.name !== null) {
      facilityId = await saveFacility(ctx, {
        name: stop.name,
        address: addressOf(stop),
        timezone: zoneForState(stop.state, company.timezone),
        detentionFreeMinutes: 120,
        notes: null,
      });

      // So the next stop on the same document matches it rather than making
      // a second copy of the same dock.
      docks.push({ id: facilityId, name: stop.name, address: addressOf(stop) });
    }

    await saveStop(ctx, {
      loadId,
      seq: index + 1,
      type: stop.type,
      facilityId,
      apptStart: stop.apptStart,
      apptEnd: stop.apptEnd,
      reference: stop.reference,
      notes: null,
    });

    made += 1;
  }

  /*
   * The rest of the reading, into whatever the load has not got.
   *
   * Stops alone left the broker, their reference, the miles and the money on
   * the document for somebody to copy out by hand — the very thing the note
   * above calls "not a feature", one field further along. The owner found it
   * the obvious way: a load with seven stops, no miles, and an estimate stuck
   * at zero because miles are what it is made of.
   *
   * Two rules keep it honest.
   *
   * Only into an empty field. A figure a person has typed is theirs, and a
   * document does not get to overwrite it.
   *
   * And only the parts that pass their own check. This reading was refused,
   * so something on it is wrong — but the refusal is per field, and the money
   * failing says nothing about the miles. Each piece is applied only if the
   * checker found no problem with that piece, which is why charges whose
   * lines do not add up, and a mileage nobody could drive, stay off the load
   * while the rest goes on. Nothing here books or invoices anything: what is
   * still missing is still missing, and a person still has to supply it.
   */
  const checked = checkDraft(reading);
  const broken = new Set(checked.problems.map((problem) => problem.field.split('.')[0]));

  const { data: load, error: loadError } = await ctx.db
    .from('loads')
    .select('customer_id, broker_ref, total_miles, empty_miles, notes')
    .eq('company_id', ctx.companyId)
    .eq('id', loadId)
    .single();

  if (loadError) fail(loadError, 'That load could not be read.');

  const filled: string[] = [];

  let customerId = load.customer_id;
  if (customerId === null && reading.brokerName !== null) {
    customerId = await saveCustomer(ctx, {
      name: reading.brokerName,
      type: 'broker',
      mcNumber: normalizeMc(reading.brokerMcNumber),
      billingEmail: null,
      // The carrier's own default answers until somebody types this broker's
      // real terms on the customer screen.
      paymentTermsDays: null,
      sendMode: 'email',
    });
    filled.push('the broker');
  }

  const takeRef = load.broker_ref === null && reading.brokerRef !== null;
  const takeMiles =
    load.total_miles === null && reading.totalMiles !== null && !broken.has('totalMiles');

  if (takeRef) filled.push('their reference');
  if (takeMiles) filled.push('the miles');

  if (filled.length > 0) {
    await saveLoad(ctx, {
      id: loadId,
      customerId,
      brokerRef: takeRef ? reading.brokerRef : load.broker_ref,
      totalMiles: takeMiles ? reading.totalMiles : load.total_miles,
      emptyMiles: load.empty_miles,
      notes: load.notes,
    });
  }

  const { count: charged, error: chargeCountError } = await ctx.db
    .from('load_charges')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', ctx.companyId)
    .eq('load_id', loadId);

  if (chargeCountError) fail(chargeCountError, 'That load\'s charges could not be read.');

  if ((charged ?? 0) === 0 && !broken.has('charges')) {
    // The same rule as a reading that became a load by itself: the lines as
    // the document printed them, or one linehaul line where it printed only a
    // total.
    const charges =
      reading.charges.length > 0
        ? reading.charges
        : reading.totalRateCents === null
          ? []
          : [
              {
                kind: 'linehaul' as const,
                description: null,
                amountCents: reading.totalRateCents,
              },
            ];

    for (const charge of charges) {
      await saveCharge(ctx, {
        loadId,
        kind: charge.kind,
        description: charge.description,
        amountCents: charge.amountCents,
        billCustomer: true,
        payDriver: false,
      });
    }

    if (charges.length > 0) filled.push('the money');
  }

  await audit.record(ctx, {
    action: 'load.stops_from_reading',
    subjectType: 'load',
    subjectId: loadId,
    after: { stops: made, filled },
  });

  return { stops: made, filled };
}

// ---------------------------------------------------------------------------
// A refused reading, into the form that types a load in
// ---------------------------------------------------------------------------
/** One stop of the New load form, filled from what the document says. */
export type FormStop = {
  type: 'pickup' | 'delivery';
  /** A saved facility's id, "new" for a place made on saving, or "" when it could not be told. */
  place: string;
  name: string;
  address: string;
  timezone: string;
  /** "2026-12-18T09:00", as a datetime-local field takes it. */
  appt: string;
  /** The latest the truck can be there, "2026-12-22T17:00", or "". */
  deadline: string;
  /** The paper gave a date and no time: the whole of that day. */
  allDay: boolean;
  reference: string;
};

/**
 * What the form starts with when the checks refused a reading.
 *
 * The owner, 20 December 2026: the reader had found fourteen stops and the
 * form still asked for a pickup and a delivery from scratch, with the
 * deliveries sitting in a table above it. The form now starts with every stop
 * it found, already matched to a saved place where there is one and otherwise
 * a new place with the name, address and time zone off the document, so the
 * only things left to type are the things the document did not have.
 * Nothing is saved until the person saves the load.
 */
export async function formFromReading(
  ctx: Ctx,
  reading: RateConDraft,
): Promise<{ stops: FormStop[]; rate: string }> {
  const [facilities, company] = await Promise.all([listFacilities(ctx), getCompany(ctx)]);
  const docks = facilities.map((facility) => ({
    id: facility.id,
    name: facility.name,
    address: facility.address,
  }));

  const stops = (reading.stops ?? []).map((stop): FormStop => {
    const matched = matchFacility(stop, docks);
    const address = addressOf(stop);
    const place = matched ?? (stop.name !== null && address !== '' ? 'new' : '');
    return {
      type: stop.type,
      place,
      name: matched === null ? (stop.name ?? '') : '',
      address: matched === null ? address : '',
      timezone: zoneForState(stop.state, company.timezone),
      appt: stop.apptStart === null ? '' : stop.apptStart.slice(0, 16),
      // A whole day is said as "any time"; otherwise the window's end is the deadline.
      deadline: stop.apptEnd === null || isWholeDay(stop.apptStart, stop.apptEnd) ? '' : stop.apptEnd.slice(0, 16),
      allDay: isWholeDay(stop.apptStart, stop.apptEnd),
      reference: stop.reference ?? '',
    };
  });

  // The money only when the money passed its own check: lines that do not
  // add up to the printed total are not a rate anybody should book on.
  const broken = new Set(checkDraft(reading).problems.map((problem) => problem.field.split('.')[0]));
  const cents = draftRateCents(reading);
  const rate =
    broken.has('charges') || cents <= 0
      ? ''
      : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

  return {
    stops: [
      ...stops.filter((stop) => stop.type === 'pickup'),
      ...stops.filter((stop) => stop.type === 'delivery'),
    ],
    rate,
  };
}
