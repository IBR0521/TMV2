'use client';

import { useState, useTransition } from 'react';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { exportReport } from '@/server/actions/reports';

/** Taking the table on screen away as a spreadsheet. */
export function ExportReport({
  from,
  to,
  view,
}: {
  from: string;
  to: string;
  view: 'load' | 'truck' | 'driver' | 'lane';
}) {
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not exported">
          {problem}
        </Notice>
      )}

      <Button
        disabled={pending || !ready}
        onClick={() =>
          startTransition(async () => {
            setProblem(null);
            const result = await exportReport({ from, to, view });

            if (!result.ok) {
              setProblem(result.error);
              return;
            }

            const url = URL.createObjectURL(new Blob([result.data.csv], { type: 'text/csv' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = `truckmates-${view}-${from}-to-${to}.csv`;
            link.click();
            URL.revokeObjectURL(url);
          })
        }
      >
        {pending ? 'Exporting' : 'Export'}
      </Button>
    </>
  );
}
