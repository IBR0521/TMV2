'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Re-reads the screen on a timer, so a map left open on a second monitor keeps
 * up with the phones. Only while the tab is showing: a hidden tab has nobody
 * to show it to, and every refresh is a round of database reads.
 */
export function RefreshEvery({ seconds }: { seconds: number }) {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);

  return null;
}
