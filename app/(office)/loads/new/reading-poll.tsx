'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { rateConState } from '@/server/actions/rate-con';

/**
 * Waits while the worker reads the document.
 *
 * Polling, not Realtime: a document is read once and the screen is open for
 * the few seconds it takes, so a subscription would be more machinery for less.
 * It gives up after two minutes rather than asking for ever — a worker that is
 * not running should say so, not spin.
 */
export function ReadingPoll({ documentId }: { documentId: string }) {
  const router = useRouter();

  useEffect(() => {
    let stop = false;
    let tries = 0;

    const tick = async () => {
      if (stop) return;
      tries += 1;

      const result = await rateConState({ documentId });
      if (stop) return;

      if (result.ok && result.data.status !== 'uploaded' && result.data.status !== 'extracting') {
        router.refresh();
        return;
      }

      if (tries < 80) window.setTimeout(() => void tick(), 1_500);
    };

    const first = window.setTimeout(() => void tick(), 1_200);

    return () => {
      stop = true;
      window.clearTimeout(first);
    };
  }, [documentId, router]);

  return null;
}
