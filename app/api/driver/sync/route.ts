import { NextResponse } from 'next/server';
import { z } from 'zod';
import { FACT_KINDS } from '@/domain/driver';
import { limitWords } from '@/domain/limits';
import { getContext } from '@/server/context';
import { ActionError } from '@/server/errors';
import { asDriver, myLoads, recordFacts } from '@/server/services/driver';
import { takeToken } from '@/server/services/limits';

/**
 * The driver app's one endpoint: here is what I did, give me the latest.
 *
 * docs/spec/architecture.md, Offline driver app: "When signal returns or the
 * app opens, the outbox is sent in order to api/driver/sync. The id makes each
 * item safe to send twice."
 *
 * It is a route handler and not a server action because the phone calls it
 * from a service worker and on its own schedule, and because sending the whole
 * outbox in one request is the point — forty taps from a day with no signal
 * must not be forty round trips over one bar of signal.
 *
 * It answers with the driver's loads as they are now, which is the other half
 * of the conflict rule: the facts go up, the office's version comes down, and
 * the phone replaces its copy rather than merging anything.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** A day of clock skew is generous; a year is a broken clock poisoning detention. */
const SKEW_MS = 86_400_000;

const Body = z.object({
  items: z
    .array(
      z.object({
        // Made on the phone when the tap happened.
        id: z.uuid(),
        kind: z.enum(FACT_KINDS),
        // Null for a photograph of the driver's own paperwork (a renewed
        // licence), which belongs to no load. Refusing it here refused the
        // whole outbox, arrivals behind it included.
        loadId: z.union([z.uuid(), z.null()]),
        stopId: z
          .union([z.uuid(), z.null()])
          .optional()
          .transform((value) => value ?? null),
        happenedAt: z
          .string()
          .refine((raw) => INSTANT.test(raw), 'That is not a time.')
          .refine(
            (raw) => Date.parse(raw) <= Date.now() + SKEW_MS,
            'That time is in the future.',
          ),
        payload: z.record(z.string(), z.unknown()).optional(),
      })
      .refine((item) => item.loadId !== null || item.kind === 'document_captured', {
        message: 'An arrival or a departure needs its load.',
      }),
    )
    // A day of taps, not a day of taps times a retry loop.
    .max(200),
});

/**
 * The ceiling on how often one phone may ask.
 *
 * This endpoint is not wrapped by action(), so the limit it would have got
 * from there is applied by hand. It is the only door on the public internet
 * that a logged-in phone can knock on as fast as it likes, and a phone in a
 * retry loop on the edge of a dead spot is not a hypothetical: it is the
 * ordinary failure of the thing this app does.
 *
 * 429 with Retry-After, because that is the answer that means "later, not
 * never". The outbox keeps what it was carrying either way — nothing a driver
 * recorded is ever dropped because of this.
 */
async function tooMuch(ctx: Awaited<ReturnType<typeof getContext>>): Promise<Response | null> {
  if (ctx === null) return null;

  const verdict = await takeToken(ctx.db, 'sync');
  if (verdict.allowed) return null;

  return NextResponse.json(
    { error: limitWords('sync', verdict.retryAfter) },
    { status: 429, headers: { 'Retry-After': String(verdict.retryAfter) } },
  );
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await getContext();
  if (ctx === null) {
    return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  }
  if (ctx.driverId === null) {
    return NextResponse.json({ error: 'This account is not a driver.' }, { status: 403 });
  }

  const slowDown = await tooMuch(ctx);
  if (slowDown !== null) return slowDown;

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

  const driver = asDriver(ctx);

  try {
    const applied = await recordFacts(driver, parsed.data.items);
    const loads = await myLoads(driver, { forPhone: true });

    return NextResponse.json({ applied, loads });
  } catch (problem) {
    // A refusal the driver can read; anything else is ours, not theirs.
    if (problem instanceof ActionError) {
      return NextResponse.json({ error: problem.message }, { status: 400 });
    }
    throw problem;
  }
}

/** The app opening with signal: no facts to send, just the latest. */
export async function GET(): Promise<Response> {
  const ctx = await getContext();
  if (ctx === null) {
    return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  }
  if (ctx.driverId === null) {
    return NextResponse.json({ error: 'This account is not a driver.' }, { status: 403 });
  }

  const slowDown = await tooMuch(ctx);
  if (slowDown !== null) return slowDown;

  return NextResponse.json({ applied: [], loads: await myLoads(asDriver(ctx), { forPhone: true }) });
}
