import type { PhotoKind, PhotoVerdict } from '../../src/domain/photo';
import type { RateConDraft } from '../../src/domain/rate-con';
import type { ReceiptDraft } from '../../src/domain/receipt';

/**
 * The seam between TruckMates and whatever reads a document.
 *
 * Everything else in the pipeline — the quota, the validation, the matching,
 * the review screen — is written against this type and never against the
 * Claude API. That is what lets the whole path be built and proven on a laptop
 * with no API key, and it is also the honest shape of the thing: a reader is
 * one step that turns bytes into a claim, and the claim is checked by code
 * either way (docs/spec/architecture.md, AI document pipeline).
 *
 * Two readers exist: ./claude.ts, which asks claude-haiku-5-5 and then
 * claude-sonnet-5-5, and ./stand-in.ts, which invents a draft so the screens
 * can be used before there is a key. Which one ran is written to
 * documents.extracted_by, so a stand-in draft can never be mistaken for a
 * reading of the carrier's own paperwork.
 */
export type Source = {
  bytes: Buffer;
  mime: string;
};

export type Reading =
  | {
      ok: true;
      draft: RateConDraft;
      /** Exactly what came back, kept on the document so a value can be traced. */
      raw: unknown;
      model: string;
      costMicros: number;
    }
  | {
      ok: false;
      /** Said to the office, in words, on the document row. */
      because: string;
      raw: unknown;
      model: string;
      costMicros: number;
    };

/**
 * A photograph of paperwork, looked at rather than read.
 *
 * A much smaller question than a rate con asks: is this the kind of document
 * the driver said it was, can the writing be made out, and — for a POD — did
 * anybody sign it. What to do about the answer is decided in
 * src/domain/photo.ts, not here and not by the model.
 */
export type Look =
  | { ok: true; verdict: PhotoVerdict; raw: unknown; model: string; costMicros: number }
  | { ok: false; because: string; raw: unknown; model: string; costMicros: number };

/**
 * A receipt, as the figures printed on it.
 *
 * Smaller than a rate con and less forgiving: a till roll is crumpled, thermal
 * and photographed at a pump. What comes back is checked by
 * src/domain/receipt.ts and never saved without somebody accepting it.
 */
export type ReceiptReading =
  | { ok: true; draft: ReceiptDraft; raw: unknown; model: string; costMicros: number }
  | { ok: false; because: string; raw: unknown; model: string; costMicros: number };

export type Reader = {
  /** Goes into documents.extracted_by. */
  readonly name: string;
  /** A rate confirmation, as a draft load. */
  read(source: Source, model: string): Promise<Reading>;
  /** A photograph the driver sent, as a verdict on it. */
  look(source: Source, model: string, expected: PhotoKind): Promise<Look>;
  /** A receipt, as a cost or a tank of fuel. */
  readReceipt(source: Source, model: string): Promise<ReceiptReading>;
};

/**
 * The ladder, from CLAUDE.md rule 5: haiku first, one retry on sonnet when the
 * first reading fails the checks in src/domain/rate-con, then manual entry.
 * A document with no rate or no stops on it is not retried: that is not a
 * misreading (worthReadingAgain).
 * There is deliberately no third model and no server-side fallback — a
 * document nobody can read reliably should land on a form, not on a more
 * expensive guess.
 */
export const MODELS = {
  first: 'claude-haiku-5-5',
  retry: 'claude-sonnet-5-5',
} as const;

/**
 * What a model can be shown. Narrower than what the office may upload: the API
 * takes PDFs, JPEG, PNG, GIF and WebP, and a photo from an iPhone arrives as
 * HEIC, which it does not. Refusing it here — before the quota is touched —
 * means the carrier is told to send a JPEG instead of being charged for a
 * failure.
 */
const READABLE_MIME: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

/**
 * Base64 adds a third to the size and the whole request has to fit in 32 MB.
 * A rate con is one to three pages; anything approaching this is not one.
 */
export const READABLE_MAX_BYTES = 20_971_520;

/** Why this file cannot be shown to a model, or null if it can. */
export function whyUnreadable(source: Source): string | null {
  if (!READABLE_MIME.includes(source.mime)) {
    return source.mime === 'image/heic'
      ? 'A HEIC photo cannot be read automatically. Send it as a JPEG, or type the load in.'
      : 'That kind of file cannot be read automatically. Upload a PDF or a photo.';
  }
  if (source.bytes.byteLength > READABLE_MAX_BYTES) {
    return 'That file is too large to read automatically. The load can be typed in.';
  }
  return null;
}

export function isPdf(source: Source): boolean {
  return source.mime === 'application/pdf';
}
