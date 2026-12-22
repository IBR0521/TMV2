import { NextResponse } from 'next/server';
import { z } from 'zod';
import { limitWords } from '@/domain/limits';
import { WORST_USEFUL_ACCURACY_M } from '@/domain/geofence';
import { getContext } from '@/server/context';
import { ActionError } from '@/server/errors';
import { asDriver } from '@/server/services/driver';
import { takeToken } from '@/server/services/limits';
import { MOST_AT_ONCE, record } from '@/server/services/positions';

/**
 * Where the truck has been.
 *
 * Its own endpoint rather than part of api/driver/sync, because the two have
 * nothing in common but the phone. The outbox is a handful of taps that must
 * all arrive and must not arrive twice; this is a steady drip of readings
 * where losing one costs nothing. Sharing a request would mean a failed
 * position holding up a POD, which is the wrong way round.
 *
 * It answers with what it noticed, not just that it stored the batch: if the
 * geofence decided the truck has reached a dock, the stop ids come back and
 * the phone redraws rather than waiting to be told at the next sync.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** A day of clock skew is generous; a year is a broken clock moving a truck. */
const SKEW_MS = 86_400_000;

const Body = z.object({
  fixes: z
    .array(
      z.object({
        at: z
          .string()
          .refine((raw) => INSTANT.test(raw), 'That is not a time.')
          .refine((raw) => Date.parse(raw) <= Date.now() + SKEW_MS, 'That time is in the future.'),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        // Refused rather than clamped: a reading the phone itself calls vague
        // is one the geofence would be wrong to believe.
        accuracyM: z
          .number()
          .min(0)
          .max(WORST_USEFUL_ACCURACY_M * 20)
          .nullable()
          .optional(),
      }),
    )
    // A phone out of signal for a shift sends its history at once. More than
    // this is not a shift, it is a loop.
    .max(MOST_AT_ONCE),
});

export async function POST(request: Request): Promise<Response> {
  const ctx = await getContext();
  if (ctx === null) {
    return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  }
  if (ctx.driverId === null) {
    return NextResponse.json({ error: 'This account is not a driver.' }, { status: 403 });
  }

  // The same allowance as the outbox: both are this phone talking, and the
  // ceiling is on the phone rather than on either conversation.
  const verdict = await takeToken(ctx.db, 'sync');
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: limitWords('sync', verdict.retryAfter) },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfter) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'That was not readable.' }, { status: 400 });
  }

  const parsed = Body.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Some of that could not be recorded.', problems: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { kept, noticed, onLoad } = await record(asDriver(ctx), parsed.data.fixes);
    return NextResponse.json({ kept, noticed, onLoad });
  } catch (problem) {
    if (problem instanceof ActionError) {
      return NextResponse.json({ error: problem.message }, { status: 400 });
    }
    throw problem;
  }
}
