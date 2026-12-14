'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { rateConState } from '@/server/actions/rate-con';

/**
 * Waits while the worker reads the document.
 *
 * Polling, not Realtime: a document is read once and the screen is open for
 * the few seconds it takes, so a subscription would be more machinery for less.
 * Past 45 seconds it also refreshes now and then, so the page can decide,
 * from how long the document has waited, to say that nothing is reading it.
 * It used to stop after two minutes without a word, which left "Reading it
 * now" on the screen for good.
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

      // Past the point the page treats as stuck, let it look again; once it
      // shows that nothing is reading, this poll is no longer on the page.
      if (tries === 32 || (tries > 32 && tries % 40 === 0)) router.refresh();
      window.setTimeout(() => void tick(), 1_500);
    };

    const first = window.setTimeout(() => void tick(), 1_200);

    return () => {
      stop = true;
      window.clearTimeout(first);
    };
  }, [documentId, router]);

  return null;
}
