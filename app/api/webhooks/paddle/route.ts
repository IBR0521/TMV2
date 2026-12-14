import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyPaddleSignature } from '@/domain/paddle-signature';
import { paddleWebhookSecret, supabaseAnonKey, supabaseUrl } from '@/env';
import type { Database } from '@/server/db/database.types';

/**
 * What Paddle tells us (docs/spec/architecture.md, Webhooks).
 *
 * A letterbox, and deliberately nothing more. It checks the signature and
 * writes the signed body down; the worker is what acts on it.
 *
 * That split is forced by two rules in CLAUDE.md that are both worth keeping:
 * worker/ holds the only service-role key, and nothing but the webhook writes
 * subscriptions. A route handler has no session to act under and no key to
 * work without one, so it cannot change a plan even if it wanted to. What an
 * attacker who owns the website gets is the ability to post things signed by
 * Paddle — which they cannot produce. Not the ability to mark any carrier as
 * paid, which is what a service-role client sitting in this file would have
 * handed them.
 *
 * The body is read as text and kept as text. Paddle signs the bytes, so
 * parsing the JSON and serialising it again breaks the signature; the row
 * stores the raw post for the worker to check for itself.
 */

// The signature is over the bytes, so this must not be cached or rewritten.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Only the envelope. What is inside is the worker's business, and this route
 * refusing a post because a field it does not use looked odd would mean
 * Paddle retrying it for hours for nothing.
 */
const Envelope = z.object({
  event_id: z.string().min(1).max(200),
  event_type: z.string().min(1).max(200),
  occurred_at: z.string().min(1).max(60),
});

export async function POST(request: Request): Promise<NextResponse> {
  const rawBody = await request.text();
  const signature = request.headers.get('paddle-signature');

  const verdict = verifyPaddleSignature(
    rawBody,
    signature,
    paddleWebhookSecret(),
    new Date(),
  );

  if (!verdict.ok) {
    // 403 and not 500: a post we have decided against is not a post Paddle
    // should keep sending. The reason is logged, never returned — an endpoint
    // that explains why a signature failed is an endpoint that helps somebody
    // work out how to pass it.
    console.warn(`paddle webhook refused: ${verdict.why}`);
    return NextResponse.json({ refused: true }, { status: 403 });
  }

  let envelope: z.infer<typeof Envelope>;
  try {
    envelope = Envelope.parse(JSON.parse(rawBody));
  } catch {
    // Signed by Paddle and still unreadable. Worth a 400 rather than a retry.
    console.warn('paddle webhook: signed, but not a notification we can read');
    return NextResponse.json({ refused: true }, { status: 400 });
  }

  const occurredAt = new Date(envelope.occurred_at);
  if (Number.isNaN(occurredAt.getTime())) {
    console.warn(`paddle webhook: ${envelope.event_id} has no readable time`);
    return NextResponse.json({ refused: true }, { status: 400 });
  }

  // No cookies: a webhook has no session, and asking for one here would make
  // Next.js treat this as a request it must not cache rather than a post it
  // must simply accept.
  const db = createClient<Database>(supabaseUrl(), supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await db.rpc('tm_record_billing_event', {
    p_event_id: envelope.event_id,
    p_event_type: envelope.event_type,
    p_occurred_at: occurredAt.toISOString(),
    p_raw_body: rawBody,
    p_signature: signature ?? '',
  });

  if (error) {
    // 500 on purpose: this one Paddle *should* send again. Losing a
    // subscription.created is a carrier who paid and cannot work.
    console.error(`paddle webhook: ${envelope.event_id} could not be stored`, error);
    return NextResponse.json({ stored: false }, { status: 500 });
  }

  // 200 whether it was new or a repeat. Paddle retries anything else, and a
  // repeat is the normal way a retry arrives; the insert ignores it and the
  // worker never sees it twice.
  return NextResponse.json({ stored: true });
}
