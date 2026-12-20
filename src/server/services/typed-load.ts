import type { Ctx } from '../context';
import type { CustomerType } from '@/domain/customers';
import * as audit from './audit';
import { saveCustomer } from './customers';
import { saveFacility } from './facilities';
import { moveLoad, saveCharge, saveLoad, saveStop } from './loads';

/**
 * A load typed in by hand, whole, in one go (owner's walkthrough, 20 December
 * 2026: "when AI was not working I was stuck with no way to add loads").
 *
 * The old form made an empty draft — customer, reference, miles — and left the
 * stops and the money to be added one at a time on the load, each stop from a
 * list of places that had to be saved somewhere else first. Typing a rate con
 * in that way took four screens. This takes the same things a rate con gives
 * the reader: who, the pickup, the delivery, the rate. A new customer or a new
 * place is made on the way, the way confirming a reading makes them.
 *
 * Nothing here involves the reader or the worker, so it works with both of
 * them down. As many pickups and deliveries as the load has go in at once
 * (owner, 20 December 2026: entering one delivery, saving and coming back for
 * the next was a waste of time); extra charges go on the load afterwards.
 */
export type TypedPlace =
  | { kind: 'saved'; facilityId: string }
  | {
      kind: 'new';
      name: string;
      address: string;
      timezone: string;
      /** Where a picked suggestion is, so the dock is on the map at once. */
      pin?: { lat: number; lng: number } | null;
    }
  | { kind: 'none' };

export type TypedStop = {
  type: 'pickup' | 'delivery';
  place: TypedPlace;
  /** Wall clock at the dock, "2026-12-21T08:00". */
  apptStart: string | null;
  /** The deadline: the latest the truck can be at the dock. */
  apptEnd?: string | null;
  /** The paper gave a date and no time: the whole of that day at the dock. */
  allDay?: boolean;
  reference: string | null;
};

export type TypedLoad = {
  customer:
    | { kind: 'saved'; customerId: string }
    | { kind: 'new'; name: string; type: CustomerType }
    | { kind: 'none' };
  brokerRef: string | null;
  rateCents: number | null;
  /** "2,201 mi at $2.80" when the rate was given per mile; null for all in. */
  rateDescription: string | null;
  totalMiles: number | null;
  notes: string | null;
  /** In the order given; saveStop keeps the pickups above the deliveries. */
  stops: TypedStop[];
  /** Book it now (everything is there), or keep it as a draft to finish later. */
  book: boolean;
  /** The document a refused reading came from; it goes on the load. */
  fromDocumentId?: string;
};

/**
 * The facility for a stop, making a new one when asked. The same new place
 * twice on one load (a rate con that stops at one warehouse to load and later
 * to drop) is made once.
 */
async function placeFor(
  ctx: Ctx,
  place: TypedPlace,
  made: Map<string, string>,
): Promise<string | null> {
  if (place.kind === 'saved') return place.facilityId;
  if (place.kind === 'none') return null;
  const key = `${place.name.trim().toLowerCase()}|${place.address.trim().toLowerCase()}`;
  const already = made.get(key);
  if (already !== undefined) return already;
  const id = await saveFacility(ctx, {
    name: place.name,
    address: place.address,
    timezone: place.timezone,
    detentionFreeMinutes: 120,
    notes: null,
    place: place.pin ?? null,
  });
  made.set(key, id);
  return id;
}

export async function createTypedLoad(ctx: Ctx, input: TypedLoad): Promise<string> {
  const customerId =
    input.customer.kind === 'saved'
      ? input.customer.customerId
      : input.customer.kind === 'new'
        ? await saveCustomer(ctx, {
            name: input.customer.name,
            type: input.customer.type,
            mcNumber: null,
            billingEmail: null,
            paymentTermsDays: null,
            sendMode: 'email',
          })
        : null;

  const loadId = await saveLoad(ctx, {
    customerId,
    brokerRef: input.brokerRef,
    totalMiles: input.totalMiles,
    emptyMiles: null,
    notes: input.notes,
    fromDocumentId: input.fromDocumentId,
  });

  const made = new Map<string, string>();
  let seq = 0;
  for (const stop of input.stops) {
    const facilityId = await placeFor(ctx, stop.place, made);
    // A stop with nothing on it at all is not a stop yet.
    if (facilityId === null && stop.apptStart === null && (stop.apptEnd ?? null) === null && stop.reference === null) continue;
    seq += 1;
    await saveStop(ctx, {
      loadId,
      seq,
      type: stop.type,
      facilityId,
      apptStart: stop.allDay === true && stop.apptStart !== null ? `${stop.apptStart.slice(0, 10)}T00:00` : stop.apptStart,
      apptEnd:
        stop.allDay === true && stop.apptStart !== null
          ? `${stop.apptStart.slice(0, 10)}T23:59`
          : (stop.apptEnd ?? null),
      reference: stop.reference,
      notes: null,
    });
  }

  if (input.rateCents !== null && input.rateCents > 0) {
    await saveCharge(ctx, {
      loadId,
      kind: 'linehaul',
      description: input.rateDescription,
      amountCents: input.rateCents,
      billCustomer: true,
      payDriver: false,
    });
  }

  // The same rule as anywhere else decides whether it can be booked: the
  // action checked the fields first, so a refusal here is a real one.
  if (input.book) await moveLoad(ctx, loadId, 'booked');

  await audit.record(ctx, {
    action: 'load.typed_in',
    subjectType: 'load',
    subjectId: loadId,
    after: { booked: input.book, newCustomer: input.customer.kind === 'new' },
  });

  return loadId;
}
