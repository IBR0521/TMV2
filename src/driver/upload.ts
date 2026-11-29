import * as tus from 'tus-js-client';
import { browserDb } from '@/server/db/browser';

/**
 * Sending a photographed document, in a way a dropped connection survives.
 *
 * Nothing is ever overwritten. Each capture gets its own name, made on the
 * phone when the photograph is taken, and a resumed upload carries on under
 * the same name rather than starting a second one — which is why a driver
 * needs only permission to put a file in, and not to read the folder or
 * replace what is in it.
 *
 * docs/spec/architecture.md: "Photos saved locally, then uploaded with
 * resumable uploads (Supabase Storage TUS), so a dropped connection resumes
 * instead of restarting." A driver pulling out of a yard loses signal halfway
 * through more often than not, and starting a six-page bill of lading again
 * from the beginning each time is how a document never arrives at all.
 *
 * The path is chosen on the phone, because the phone may be offline when the
 * photograph is taken and there is nobody to ask. It is always inside this
 * carrier's own folder, and the storage policy checks that again on the way
 * in — a client never decides where a file may go, it only proposes.
 */
const CHUNK = 6 * 1024 * 1024;

export function uploadPath(companyId: string, id: string): string {
  return `${companyId}/${id}.pdf`;
}

export async function uploadPdf(path: string, bytes: Uint8Array): Promise<boolean> {
  const db = browserDb();
  const { data } = await db.auth.getSession();
  const token = data.session?.access_token;
  if (token === undefined) return false;

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (base === undefined) return false;

  const file = new Blob([bytes as BlobPart], { type: 'application/pdf' });

  return new Promise<boolean>((resolve) => {
    const upload = new tus.Upload(file, {
      endpoint: `${base}/storage/v1/upload/resumable`,
      retryDelays: [0, 3_000, 10_000, 30_000],
      headers: {
        authorization: `Bearer ${token}`,
      },
      // Supabase's resumable endpoint takes exactly this chunk size.
      chunkSize: CHUNK,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: {
        bucketName: 'documents',
        objectName: path,
        contentType: 'application/pdf',
      },
      onSuccess: () => resolve(true),
      onError: () => resolve(false),
    });

    // Carry on from wherever a previous attempt stopped.
    void upload.findPreviousUploads().then((previous) => {
      if (previous.length > 0 && previous[0] !== undefined) {
        upload.resumeFromPreviousUpload(previous[0]);
      }
      upload.start();
    });
  });
}
