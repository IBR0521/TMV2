'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { buildQuarter, exportQuarter, markFiled } from '@/server/actions/ifta';

/**
 * Working the quarter out, taking it away as a CSV, and writing down that it
 * was filed.
 *
 * Filing itself happens on a state portal — TruckMates does not file anything
 * — so "Mark filed" is a record of what the carrier did, and it locks the
 * return to what was sent.
 */
export function IftaActions({
  reportId,
  label,
  year,
  quarter,
  filed,
  unfinished,
}: {
  reportId: string | null;
  label: string;
  year: number;
  quarter: number;
  filed: boolean;
  /**
   * What the return still leaves out, or null. While something is missing,
   * filing is not the next step, so "Mark filed" is not the primary button.
   */
  unfinished: string | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  function run(work: () => Promise<void>) {
    setProblem(null);
    setSaid(null);
    startTransition(async () => {
      await work();
      router.refresh();
    });
  }

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not done">
          {problem}
        </Notice>
      )}
      {said === null ? null : <Notice label="Done">{said}</Notice>}

      <div className="flex flex-wrap gap-2">
        {filed ? null : (
          <Button
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await buildQuarter({ year, quarter });

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                setSaid(`${label} worked out from the miles and the fuel as they are now.`);
              })
            }
          >
            {reportId === null ? `Build ${label}` : 'Work it out again'}
          </Button>
        )}

        {reportId === null ? null : (
          <Button
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await exportQuarter({ reportId });

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                const url = URL.createObjectURL(
                  new Blob([result.data.csv], { type: 'text/csv' }),
                );
                const link = document.createElement('a');
                link.href = url;
                link.download = `ifta-${year}-q${quarter}.csv`;
                link.click();
                URL.revokeObjectURL(url);

                setSaid('Downloaded. Type it into your state portal from this.');
              })
            }
          >
            Export
          </Button>
        )}

        {reportId === null || filed ? null : (
          <Button
            variant={unfinished === null ? 'primary' : undefined}
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await markFiled({ reportId, note: '' });

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                setSaid('Marked filed. This return is now what was sent.');
              })
            }
          >
            Mark filed
          </Button>
        )}
      </div>
    </>
  );
}
