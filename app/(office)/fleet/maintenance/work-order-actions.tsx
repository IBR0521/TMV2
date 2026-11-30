'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { voidWorkOrder } from '@/server/actions/maintenance';

/**
 * What can be done with an open work order from the list: finish it on its own
 * form, or void it.
 *
 * Voiding asks twice. A work order carries money — once it is done its cost is
 * an expense against the truck — and a financial record is voided, never
 * deleted (CLAUDE.md rule 2), so voiding takes the expense back out rather
 * than leaving the truck looking more expensive than it was.
 */
export function WorkOrderActions({ workOrderId }: { workOrderId: string }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function cancel() {
    setProblem(null);
    startTransition(async () => {
      const result = await voidWorkOrder({ workOrderId });
      if (!result.ok) {
        setProblem(result.error);
        setAsking(false);
        return;
      }
      setAsking(false);
      router.refresh();
    });
  }

  return (
    <>
      <span className="inline-flex items-center gap-2">
        <Button size="sm" href={`/fleet/maintenance/new?id=${workOrderId}`}>
          Finish it
        </Button>
        {asking ? (
          <>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button size="sm" disabled={pending || !ready} onClick={cancel}>
              {pending ? 'Voiding' : 'Yes, void it'}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" disabled={!ready} onClick={() => setAsking(true)}>
            Void
          </Button>
        )}
      </span>
      {problem === null ? null : (
        <Notice tone="warning" label="Not voided">
          {problem}
        </Notice>
      )}
    </>
  );
}
