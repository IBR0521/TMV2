import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_TYPES,
  MOST_BYTES,
  PHOTO_TYPES,
  accepts,
  refusalFor,
  typeWords,
} from '@/domain/uploads';

const MIGRATION = join(
  process.cwd(),
  'supabase/migrations/20261126000300_documents_bucket.sql',
);

describe('what a carrier may upload', () => {
  /**
   * The gate and the picker have to agree.
   *
   * The bucket is the real gate and rejects anything else whatever the page
   * asked for. But when the picker is narrower, a carrier cannot select a file
   * they are entitled to upload and nothing on screen says why; when it is
   * wider, the upload fails after the wait with a storage error nobody wrote.
   * Both had happened: the rate confirmation screen left HEIC out, so a photo
   * from an iPhone could not be chosen, and the driver's camera said image/*.
   */
  it('lists exactly what the bucket accepts', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    const inBucket = [...sql.matchAll(/'((?:image|application)\/[a-z]+)'/g)].map(
      (match) => match[1],
    );

    expect(inBucket.length).toBeGreaterThan(0);
    expect([...DOCUMENT_TYPES].sort()).toEqual([...new Set(inBucket)].sort());
  });

  it('agrees with the bucket about how big a file may be', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    const digits = /^\s*(\d[\d_]*),\s*$/m.exec(sql)?.[1];
    const bytes = Number((digits ?? '0').replaceAll('_', ''));
    expect(bytes).toBe(MOST_BYTES);
  });

  it('never offers to take an SVG', () => {
    // A script that renders as a picture. Served back from our own domain it
    // would run with our origin.
    expect(accepts()).not.toContain('svg');
    expect(accepts(PHOTO_TYPES)).not.toContain('svg');
    expect(accepts(PHOTO_TYPES)).not.toContain('*');
  });

  it('offers a camera the image kinds and not the PDF', () => {
    expect(PHOTO_TYPES).toContain('image/heic');
    expect(PHOTO_TYPES).not.toContain('application/pdf');
  });

  it('says what to do about a file it will not take', () => {
    const refused = refusalFor({ name: 'rate con.gif', type: 'image/gif', size: 1_000 });
    expect(refused).toContain('rate con.gif');
    expect(refused).toContain('HEIC');
    expect(refused).toContain('PDF');
  });

  it('says how big the file actually was', () => {
    const refused = refusalFor({
      name: 'scan.pdf',
      type: 'application/pdf',
      size: 40 * 1_048_576,
    });
    expect(refused).toBe('scan.pdf is 40 MB. The limit is 25 MB.');
  });

  it('takes a photograph from a phone', () => {
    expect(
      refusalFor({ name: 'IMG_4417.HEIC', type: 'image/heic', size: 3_200_000 }),
    ).toBeNull();
  });

  it('reads as a sentence', () => {
    expect(typeWords()).toBe('JPEG, PNG, WebP, HEIC or PDF');
  });
});
