/**
 * What a carrier may upload, and what to say when something is refused.
 *
 * The bucket is the real gate: storage.buckets.allowed_mime_types rejects
 * anything else no matter what the page asked for, which is the right way
 * round — a file picker is a suggestion, and a determined browser can post
 * whatever it likes. But the picker and the gate have to agree, or one of two
 * bad things happens: the picker is narrower and a file the carrier is
 * entitled to upload is greyed out for no visible reason, or it is wider and
 * the upload fails late, after the wait, with a storage error nobody wrote.
 *
 * Both were happening. The rate confirmation screen left HEIC out, so a
 * photograph taken on an iPhone — the most likely way a rate con ever reaches
 * this product — could not be selected at all. The driver's camera screen said
 * image/*, which promises every format a browser knows and is a lie about four
 * of them.
 *
 * The list is short on purpose. An upload bucket that takes anything is a
 * place to host malware, and SVG in particular is a script that renders as a
 * picture: served back from our own domain it would run with our origin. A
 * trucking document is a photograph or a scan. These five cover that.
 */

export const DOCUMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** The same list without the PDF, for a screen whose input is a camera. */
export const PHOTO_TYPES = DOCUMENT_TYPES.filter((type) => type.startsWith('image/'));

/**
 * What the document reader can actually read, which is a shorter list.
 *
 * HEIC is stored happily and shown back happily — it is a photograph like any
 * other once it is in the bucket. It cannot be sent to a model: the API takes
 * JPEG, PNG, WebP and GIF, and HEIC is none of them.
 *
 * So the two lists are different on purpose, and the difference is not a
 * tidiness problem to be smoothed away. A screen whose whole point is reading
 * the file — the one with the "Read it" button on it — must offer only this
 * list, or an iPhone photo is accepted, uploaded, and then refused, which is a
 * worse experience than never offering it. (I made exactly that mistake
 * earlier today by assuming the shorter list was an oversight.) A screen that
 * only keeps the file takes the longer one.
 */
export const READABLE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type ReadableType = (typeof READABLE_TYPES)[number];

/** 25 MB. A photo of a CDL or a scanned rate confirmation, not a video. */
export const MOST_BYTES = 26_214_400;

/** The accept attribute for a file input, from one of the lists above. */
export function accepts(types: readonly string[] = DOCUMENT_TYPES): string {
  return types.join(',');
}

const SHORT: Record<string, string> = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/heic': 'HEIC',
  'application/pdf': 'PDF',
};

/** "JPEG, PNG, WebP, HEIC or PDF" — for a refusal somebody has to act on. */
export function typeWords(types: readonly string[] = DOCUMENT_TYPES): string {
  const names = types.map((type) => SHORT[type] ?? type);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * Why this file cannot be uploaded, or null if it can.
 *
 * Says the thing the person can do something about. "Unsupported media type"
 * is what the bucket says; it is not what a dispatcher with a photograph on
 * their desk needs to read.
 */
export function refusalFor(
  file: { name: string; type: string; size: number },
  types: readonly string[] = DOCUMENT_TYPES,
): string | null {
  if (file.size > MOST_BYTES) {
    const mb = Math.round(file.size / 1_048_576);
    return `${file.name} is ${mb} MB. The limit is 25 MB.`;
  }
  if (!types.includes(file.type)) {
    return `${file.name} is not a kind of file we can read. Use ${typeWords(types)}.`;
  }
  return null;
}
