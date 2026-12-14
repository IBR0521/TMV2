import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Is this really from Paddle?
 *
 * Paddle signs each webhook with a header of the form
 * `ts=1671552777;h1=eb4d0dc...`: the signature is HMAC-SHA256 over
 * `${ts}:${rawBody}`, keyed with the endpoint's secret. So the raw bytes of
 * the request matter — parse the JSON and re-serialise it and the signature
 * stops matching, which is why the body travels as text everywhere in this
 * codebase and the row keeps it that way.
 *
 * Pure, with the clock as an argument like everything else in src/domain, so
 * a replay far in the past can be tested without waiting for one.
 */

/** How stale a signed post may be. Paddle retries for hours; a day is plenty. */
export const MOST_AGE_MS = 86_400_000;

export type SignatureVerdict =
  | { ok: true }
  | { ok: false; why: 'malformed' | 'stale' | 'mismatch' | 'no secret' };

/** Pull ts and h1 out of the header, tolerating spaces and extra parts. */
export function parseSignatureHeader(
  header: string | null,
): { ts: string; h1: string } | null {
  if (header === null) return null;

  const parts = new Map<string, string>();
  for (const piece of header.split(';')) {
    const at = piece.indexOf('=');
    if (at <= 0) continue;
    parts.set(piece.slice(0, at).trim(), piece.slice(at + 1).trim());
  }

  const ts = parts.get('ts');
  const h1 = parts.get('h1');
  if (ts === undefined || h1 === undefined) return null;
  if (!/^\d+$/.test(ts) || !/^[0-9a-f]+$/i.test(h1)) return null;

  return { ts, h1 };
}

export function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  now: Date,
): SignatureVerdict {
  if (secret.trim() === '') return { ok: false, why: 'no secret' };

  const parsed = parseSignatureHeader(header);
  if (parsed === null) return { ok: false, why: 'malformed' };

  // Seconds, as Paddle sends them.
  const signedAt = Number(parsed.ts) * 1000;
  if (Math.abs(now.getTime() - signedAt) > MOST_AGE_MS) {
    return { ok: false, why: 'stale' };
  }

  const expected = createHmac('sha256', secret)
    .update(`${parsed.ts}:${rawBody}`)
    .digest('hex');

  // Constant time, and only once the lengths agree: timingSafeEqual throws on
  // a length mismatch, and a thrown error in a webhook is a 500 that makes
  // Paddle retry a post we have already decided to refuse.
  const mine = Buffer.from(expected, 'utf8');
  const theirs = Buffer.from(parsed.h1.toLowerCase(), 'utf8');
  if (mine.length !== theirs.length) return { ok: false, why: 'mismatch' };

  return timingSafeEqual(mine, theirs) ? { ok: true } : { ok: false, why: 'mismatch' };
}

/** What the signature would be, for tests and for signing a replay by hand. */
export function signPaddleBody(rawBody: string, secret: string, at: Date): string {
  const ts = Math.floor(at.getTime() / 1000).toString();
  const h1 = createHmac('sha256', secret).update(`${ts}:${rawBody}`).digest('hex');
  return `ts=${ts};h1=${h1}`;
}
