'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { recordMyStop } from '@/server/actions/driver-web';

/**
 * The one button for the stop the driver is at: "I've arrived", then
 * "Loaded and leaving". The page's primary action, because it is the next step
 * for the load on screen.
 */
export function StopButton({
  loadId,
  stopId,
  kind,
  label,
}: {
  loadId: string;
  stopId: string;
  kind: 'arrived' | 'departed';
  label: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <>
      <Button
        variant="primary"
        disabled={pending || !ready}
        onClick={() =>
          startTransition(async () => {
            setProblem(null);
            const result = await recordMyStop({ loadId, stopId, kind });
            if (!result.ok) setProblem(result.error);
            router.refresh();
          })
        }
      >
        {pending ? 'Recording' : label}
      </Button>
      {problem === null ? null : (
        <Notice tone="warning" label="Not recorded">
          {problem}
        </Notice>
      )}
    </>
  );
}
