'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { sendTestPing } from '@/server/actions/automation';

/**
 * Phase 1 scaffolding. One click writes an automation_test_pings row, which
 * fires the trigger that records the event and queues the worker job in the
 * same transaction; the card it produces appears below without a refresh.
 *
 * It is only on screen where the app is being built or tested
 * (NEXT_PUBLIC_DESIGN_PREVIEW=1, which local dev and CI set and production
 * does not). A carrier opening Today should see their work, not ours — and
 * Today may have only one primary button, which is New load.
 */
export function TestEventButton() {
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (process.env.NEXT_PUBLIC_DESIGN_PREVIEW !== '1') return null;

  return (
    <>
      <Button
        disabled={pending || !ready}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await sendTestPing({ note: 'Sent from Today' });
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? 'Sending' : 'Send test event'}
      </Button>
      {error ? <span className="text-13 text-warning">{error}</span> : null}
    </>
  );
}
