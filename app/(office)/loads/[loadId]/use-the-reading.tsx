'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { makeStopsFromReading } from '@/server/actions/rate-con';

/**
 * The button that was missing.
 *
 * The reading sat on the load, correct, and the only way to use it was to
 * type it all in again from a table on the same screen. This makes the stops.
 *
 * It is not the primary button on this page: the primary one is whatever the
 * load's own next step is. This is a shortcut past some typing, which is a
 * different kind of thing, and the screen should not pretend otherwise.
 */
export function UseTheReading({ loadId, stops }: { loadId: string; stops: number }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const make = () => {
    setError(null);

    startTransition(async () => {
      const result = await makeStopsFromReading({ loadId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not made">
          {error}
        </Notice>
      )}

      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <p className="m-0 text-13 text-text-muted max-w-xl">
          Docks that are not on record yet are added from the document, with the time zone read
          off the state. Check them: a dock made this way is the document&rsquo;s word, not yours.
        </p>
        <Button disabled={!ready || pending} onClick={make}>
          {pending
            ? 'Making the stops…'
            : `Make ${stops} ${stops === 1 ? 'stop' : 'stops'} from this`}
        </Button>
      </div>
    </>
  );
}
