import { jpegSize, type Page } from '@/domain/pdf';

/**
 * A photograph, from the camera to something worth uploading.
 *
 * A phone takes a four-megabyte picture of a piece of paper. Sending that over
 * one bar of signal is most of a driver's waiting time, and none of the detail
 * is readable anyway once the paper is flat in the frame. So it is drawn onto
 * a canvas at a sane size and re-encoded as a JPEG, which does three jobs at
 * once:
 *
 *   * it gets the size down to something that uploads in a yard;
 *   * it turns an iPhone's HEIC into a JPEG, which is what a PDF can embed
 *     and what the reader can look at;
 *   * it gives the driver exactly the bytes we are going to send, so what they
 *     see on screen is what the office gets.
 *
 * A file that is already a small JPEG is left exactly as it is. Re-encoding
 * something that does not need it only loses detail.
 */
const MAX_EDGE = 1600;
const QUALITY = 0.72;
const ALREADY_SMALL = 1_000_000;

export async function photoFrom(file: File): Promise<Page | null> {
  const original = new Uint8Array(await file.arrayBuffer());
  const asIs = jpegSize(original);

  if (
    file.type === 'image/jpeg'
    && asIs !== null
    && file.size <= ALREADY_SMALL
    && Math.max(asIs.width, asIs.height) <= MAX_EDGE
  ) {
    return { bytes: original, size: asIs };
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));

  const context = canvas.getContext('2d');
  if (context === null) return null;

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', QUALITY);
  });
  if (blob === null) return null;

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const size = jpegSize(bytes);
  if (size === null) return null;

  return { bytes, size };
}
