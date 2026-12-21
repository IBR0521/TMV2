'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { CUSTOMER_TYPES } from '@/domain/customers';
import { isUsTimezone } from '@/domain/facilities';
import { CHARGE_KINDS, LOAD_STATUSES, parseMoneyToCents, perMileCents, perMileWords } from '@/domain/load';
import { action } from '../action';
import * as loads from '../services/loads';
import { createTypedLoad, type TypedPlace, type TypedStop } from '../services/typed-load';

/**
 * Thin wrappers. No schema here carries a company_id — the wrapper refuses to
 * build if one does — and no schema decides anything about a load's status:
 * that is src/domain/load.ts, through the service.
 *
 * Dispatchers and owners move loads. Accounting sees the Loads section in the
 * menu and can read them, but putting a truck on the road is not their job.
 */
const DISPATCH = ['owner', 'dispatcher'] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .default('')
    .transform((value) => (value === '' ? null : value));

const miles = z
  .union([z.number(), z.string()])
  .optional()
  .default('')
  .transform((raw) => {
    if (typeof raw === 'number') return raw;
    const cleaned = raw.trim().replace(/,/g, '');
    return cleaned === '' ? null : Number(cleaned);
  })
  .refine(
    (value) => value === null || (Number.isInteger(value) && value >= 0 && value <= 20_000),
    'Enter the miles as a whole number.',
  );

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .default('')
  .transform((value) => (value === '' ? null : value));

export const saveLoad = action(
  z.object({
    id: z.uuid().optional(),
    customerId: optionalId,
    brokerRef: optionalText(60),
    totalMiles: miles,
    emptyMiles: miles,
    notes: optionalText(2_000),
    fromDocumentId: z.uuid().optional(),
  }),
  DISPATCH,
  async (ctx, input) => {
    const loadId = await loads.saveLoad(ctx, {
      id: input.id,
      customerId: input.customerId,
      brokerRef: input.brokerRef,
      totalMiles: input.totalMiles,
      emptyMiles: input.emptyMiles,
      notes: input.notes,
      fromDocumentId: input.fromDocumentId,
    });

    revalidatePath('/loads');
    revalidatePath(`/loads/${loadId}`);
    return { loadId };
  },
);

/**
 * The one way a load changes status. The domain decides whether it may and
 * what else happens; a refusal comes back as the sentence it wrote.
 */
export const moveLoad = action(
  z.object({ loadId: z.uuid(), to: z.enum(LOAD_STATUSES) }),
  DISPATCH,
  async (ctx, input) => {
    await loads.moveLoad(ctx, input.loadId, input.to);

    revalidatePath('/loads');
    revalidatePath(`/loads/${input.loadId}`);
    revalidatePath('/dispatch');
    return { status: input.to };
  },
);

export const assignLoad = action(
  z.object({
    loadId: z.uuid(),
    driverId: z.uuid(),
    truckId: z.uuid(),
    trailerId: optionalId,
  }),
  DISPATCH,
  async (ctx, input) => {
    await loads.assign(ctx, input.loadId, input.driverId, input.truckId, input.trailerId);

    revalidatePath('/loads');
    revalidatePath(`/loads/${input.loadId}`);
    revalidatePath('/dispatch');
    return { assigned: true };
  },
);

// ---------------------------------------------------------------------------
// Stops and charges
// ---------------------------------------------------------------------------
/**
 * A wall-clock time, passed through untouched.
 *
 * It means that time at the dock, and only the service knows which dock, so
 * converting it here would be guessing — which is exactly how an 08:00 Memphis
 * pickup once became 21:00 the day before.
 */
const when = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine(
    (raw) => raw === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw),
    'Enter the appointment as a date and time.',
  )
  .transform((raw) => (raw === '' ? null : raw));

export const saveStop = action(
  z.object({
    id: z.uuid().optional(),
    loadId: z.uuid(),
    seq: z.coerce.number().int().min(1).max(50),
    type: z.enum(['pickup', 'delivery']),
    facilityId: optionalId,
    apptStart: when,
    apptEnd: when,
    reference: optionalText(60),
    notes: optionalText(1_000),
  }).refine((input) => input.apptStart === null || input.apptEnd === null || input.apptEnd >= input.apptStart, {
    path: ['apptEnd'],
    message: 'The deadline is before the appointment.',
  }),
  DISPATCH,
  async (ctx, input) => {
    const stopId = await loads.saveStop(ctx, {
      id: input.id,
      loadId: input.loadId,
      seq: input.seq,
      type: input.type,
      facilityId: input.facilityId,
      apptStart: input.apptStart,
      apptEnd: input.apptEnd,
      reference: input.reference,
      notes: input.notes,
    });

    revalidatePath(`/loads/${input.loadId}`);
    return { stopId };
  },
);

export const removeStop = action(
  z.object({ stopId: z.uuid(), loadId: z.uuid() }),
  DISPATCH,
  async (ctx, input) => {
    await loads.removeStop(ctx, input.stopId);
    revalidatePath(`/loads/${input.loadId}`);
    return { removed: true };
  },
);

export const moveStop = action(
  z.object({ loadId: z.uuid(), stopId: z.uuid(), direction: z.enum(['up', 'down']) }),
  DISPATCH,
  async (ctx, input) => {
    await loads.moveLoadStop(ctx, input.loadId, input.stopId, input.direction);
    revalidatePath(`/loads/${input.loadId}`);
    return { moved: true };
  },
);

/** Arriving and leaving a stop, entered by the office until the driver app. */
export const markStopTime = action(
  z.object({
    stopId: z.uuid(),
    loadId: z.uuid(),
    field: z.enum(['arrived_at', 'departed_at']),
    // Also a wall-clock time at the dock, for the same reason.
    at: z
      .string()
      .trim()
      .refine(
        (raw) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw),
        'Enter a date and time.',
      ),
  }),
  DISPATCH,
  async (ctx, input) => {
    await loads.markStopTime(ctx, input.stopId, input.field, input.at);
    revalidatePath(`/loads/${input.loadId}`);
    return { marked: true };
  },
);

/**
 * Money arrives as what a person typed — "2,712.00" — and is stored as cents.
 * Nothing here ever holds a float: the string is parsed to cents directly.
 */
const amountCents = z
  .string()
  .trim()
  .min(1, 'Enter an amount.')
  .refine(
    (raw) => parseMoneyToCents(raw) !== null,
    'Enter an amount like 2712 or 2712.50',
  )
  .transform((raw) => parseMoneyToCents(raw) ?? 0);

export const saveCharge = action(
  z.object({
    id: z.uuid().optional(),
    loadId: z.uuid(),
    kind: z.enum(CHARGE_KINDS),
    description: optionalText(200),
    amount: amountCents,
    billCustomer: z.coerce.boolean().optional().default(true),
    payDriver: z.coerce.boolean().optional().default(false),
  }),
  DISPATCH,
  async (ctx, input) => {
    const chargeId = await loads.saveCharge(ctx, {
      id: input.id,
      loadId: input.loadId,
      kind: input.kind,
      description: input.description,
      amountCents: input.amount,
      billCustomer: input.billCustomer,
      payDriver: input.payDriver,
    });

    revalidatePath('/loads');
    revalidatePath(`/loads/${input.loadId}`);
    return { chargeId };
  },
);

export const removeCharge = action(
  z.object({ chargeId: z.uuid(), loadId: z.uuid() }),
  DISPATCH,
  async (ctx, input) => {
    await loads.removeCharge(ctx, input.chargeId);
    revalidatePath('/loads');
    revalidatePath(`/loads/${input.loadId}`);
    return { removed: true };
  },
);

// ---------------------------------------------------------------------------
// Check calls
// ---------------------------------------------------------------------------
export const addCheckCall = action(
  z.object({
    loadId: z.uuid(),
    // A wall clock in the carrier's own zone, as the field shows it. It used
    // to be parsed here, on the server, so it was read in the server's zone
    // (UTC on the live site) and saved hours off. The service reads it in the
    // company's zone.
    at: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, 'Enter when the call was.'),
    location: z.string().trim().min(2, 'Where is the truck?').max(200),
    note: optionalText(500),
  }),
  DISPATCH,
  async (ctx, input) => {
    const id = await loads.addCheckCall(ctx, input.loadId, input.at, input.location, input.note);
    revalidatePath(`/loads/${input.loadId}`);
    return { checkCallId: id };
  },
);

export const removeCheckCall = action(
  z.object({ checkCallId: z.uuid(), loadId: z.uuid() }),
  DISPATCH,
  async (ctx, input) => {
    await loads.removeCheckCall(ctx, input.checkCallId);
    revalidatePath(`/loads/${input.loadId}`);
    return { removed: true };
  },
);

// ---------------------------------------------------------------------------
// A load typed in whole (src/server/services/typed-load.ts)
// ---------------------------------------------------------------------------
const placeChoice = z.union([z.uuid(), z.literal(''), z.literal('new')]).optional().default('');

const typedStopForm = z.object({
  type: z.enum(['pickup', 'delivery']),
  place: placeChoice,
  name: optionalText(120),
  address: optionalText(300),
  timezone: z.string().optional().default(''),
  appt: when,
  /** The latest the truck can be at the dock. */
  deadline: when.optional(),
  /** A date with no time, from the paper: the whole of that day. */
  allDay: z.boolean().optional().default(false),
  /** Coordinates of a picked address suggestion; absent when it was typed. */
  pin: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .nullable()
    .optional(),
  reference: optionalText(60),
});

const typedLoadForm = z
  .object({
    customer: placeChoice,
    newCustomerName: optionalText(120),
    newCustomerType: z.enum(CUSTOMER_TYPES).optional().default('broker'),
    brokerRef: optionalText(60),
    rate: z
      .string()
      .trim()
      .optional()
      .default('')
      .refine((raw) => raw === '' || (parseMoneyToCents(raw) ?? 0) > 0, 'Enter the rate like 2712 or 2712.50')
      .transform((raw) => (raw === '' ? null : parseMoneyToCents(raw))),
    /** Whether the rate is the whole load or a rate per mile (times the total miles). */
    rateBasis: z.enum(['all_in', 'per_mile']).optional().default('all_in'),
    totalMiles: miles,
    notes: optionalText(2_000),
    /** Every pickup and delivery, as many as the load has. */
    stops: z.array(typedStopForm).max(60, 'That is more stops than one load can hold.').default([]),
    book: z.boolean(),
    fromDocumentId: z.uuid().optional(),
  })
  .superRefine((input, issue) => {
    const say = (path: (string | number)[], message: string) =>
      issue.addIssue({ code: 'custom', path, message });

    if (input.customer === 'new' && input.newCustomerName === null) say(['newCustomerName'], 'Enter the customer’s name.');

    // By the mile, the miles are what the money is made of.
    if (input.rateBasis === 'per_mile' && input.rate !== null && !(input.totalMiles !== null && input.totalMiles > 0)) {
      say(['totalMiles'], 'Enter the total miles: the rate is per mile.');
    }

    for (const [index, stop] of input.stops.entries()) {
      const deadline = stop.deadline ?? null;
      if (stop.appt !== null && deadline !== null && deadline < stop.appt) {
        say(['stops', index, 'deadline'], 'The deadline is before the appointment.');
      }
    }

    for (const [index, stop] of input.stops.entries()) {
      if (stop.place !== 'new') continue;
      if (stop.name === null) say(['stops', index, 'name'], 'Enter the name of the place.');
      if (stop.address === null) say(['stops', index, 'address'], 'Enter the address.');
      if (!isUsTimezone(stop.timezone)) say(['stops', index, 'timezone'], 'Choose the time zone.');
    }

    // Booking needs what any booking needs; a draft can be finished later.
    if (input.book) {
      if (input.customer === '') say(['customer'], 'Choose the customer, or save it as a draft.');
      if (input.rate === null) say(['rate'], 'Enter the rate, or save it as a draft.');
      if (!input.stops.some((stop) => stop.type === 'pickup')) {
        say(['stops'], 'Add where it picks up, or save it as a draft.');
      }
      if (!input.stops.some((stop) => stop.type === 'delivery')) {
        say(['stops'], 'Add where it delivers, or save it as a draft.');
      }
      for (const [index, stop] of input.stops.entries()) {
        if (stop.place === '') {
          say(['stops', index, 'place'], 'Choose where this stop is, or save it as a draft.');
        }
      }
    }
  });

function typedStopOf(stop: z.infer<typeof typedStopForm>): TypedStop {
  const place: TypedPlace =
    stop.place === 'new'
      ? {
          kind: 'new',
          name: stop.name ?? '',
          address: stop.address ?? '',
          timezone: stop.timezone,
          pin: stop.pin ?? null,
        }
      : stop.place === ''
        ? { kind: 'none' }
        : { kind: 'saved', facilityId: stop.place };
  return {
    type: stop.type,
    place,
    apptStart: stop.appt ?? null,
    apptEnd: stop.deadline ?? null,
    allDay: stop.allDay,
    reference: stop.reference,
  };
}

export const typeInLoad = action(typedLoadForm, DISPATCH, async (ctx, input) => {
  const loadId = await createTypedLoad(ctx, {
    customer:
      input.customer === 'new'
        ? { kind: 'new', name: input.newCustomerName ?? '', type: input.newCustomerType }
        : input.customer === ''
          ? { kind: 'none' }
          : { kind: 'saved', customerId: input.customer },
    brokerRef: input.brokerRef,
    ...(input.rateBasis === 'per_mile' && input.rate !== null && input.totalMiles !== null
      ? {
          rateCents: perMileCents(input.rate, input.totalMiles),
          rateDescription: perMileWords(input.rate, input.totalMiles),
        }
      : { rateCents: input.rate, rateDescription: null }),
    totalMiles: input.totalMiles,
    notes: input.notes,
    stops: input.stops.map(typedStopOf),
    book: input.book,
    fromDocumentId: input.fromDocumentId,
  });

  revalidatePath('/loads');
  revalidatePath('/customers');
  return { loadId };
});
