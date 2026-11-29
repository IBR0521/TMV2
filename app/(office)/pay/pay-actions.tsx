'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { approveWeek, buildThisWeek, markSettlementsPaid } from '@/server/actions/settlements';

/**
 * The two clicks flow 4 is built around: approve the week, and mark it paid
 * once the bank transfer has gone.
 *
 * "Approve all" takes the settlements nobody has to look at and leaves the
 * ones that still carry an exception, then says which: approving pay nobody
 * has read is exactly what the exceptions exist to prevent.
 */
export function PayActions({
  periodStart,
  readyToApprove,
  approvedIds,
  canApprove,
}: {
  periodStart: string | null;
  readyToApprove: number;
  approvedIds: string[];
  canApprove: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function run(what: () => Promise<void>) {
    setSaid(null);
    setProblem(null);
    startTransition(async () => {
      await what();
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
        <Button
          disabled={pending || !ready}
          onClick={() =>
            run(async () => {
              const result = await buildThisWeek({});
              if (!result.ok) {
                setProblem(result.error);
                return;
              }
              setSaid('Building the week that has just closed. Give it a moment.');
            })
          }
        >
          {pending ? 'Working' : 'Build this week'}
        </Button>

        {approvedIds.length === 0 ? null : (
          <Button
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await markSettlementsPaid({
                  settlementIds: approvedIds,
                  reference: '',
                });

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                setSaid(
                  `${result.data.paid} ${result.data.paid === 1 ? 'settlement' : 'settlements'} marked paid.`,
                );
              })
            }
          >
            Mark {approvedIds.length} paid
          </Button>
        )}

        {!canApprove || periodStart === null || readyToApprove === 0 ? null : (
          <Button
            variant="primary"
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await approveWeek({ periodStart });

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                const { approved, left } = result.data;
                setSaid(
                  left === 0
                    ? `${approved} approved. Nothing left to look at.`
                    : `${approved} approved. ${left} still ${left === 1 ? 'needs' : 'need'} a look.`,
                );
              })
            }
          >
            Approve all {readyToApprove}
          </Button>
        )}
      </div>
    </>
  );
}
