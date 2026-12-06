'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { openFromSchedule } from '@/server/actions/maintenance';

/**
 * Booking a schedule in: one click opens a planned work order against it, the
 * same service the maintenance.due card calls when the office accepts it
 * (CLAUDE.md rule 4 — one service, two ways in).
 */
export function PlanService({ scheduleId }: { scheduleId: string }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  function book() {
    setProblem(null);
    startTransition(async () => {
      const result = await openFromSchedule({ scheduleId });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      router.push(`/fleet/maintenance/new?id=${result.data.workOrderId}`);
    });
  }

  return (
    <>
      <Button size="sm" disabled={pending || !ready} onClick={book}>
        {pending ? 'Opening' : 'Book it in'}
      </Button>
      {problem === null ? null : (
        <Notice tone="warning" label="Not opened">
          {problem}
        </Notice>
      )}
    </>
  );
}
