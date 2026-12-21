'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormGrid, Input, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import {
  approveWeek,
  buildThisWeek,
  exportPayRun,
  markSettlementsPaid,
} from '@/server/actions/settlements';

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
  const [reference, setReference] = useState('');
  const [buildDay, setBuildDay] = useState('');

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

      <FormGrid columns={3}>
        <Field
          label="Build a week"
          hint="Pick any day in the week. Leave it empty for the week that just ended."
        >
          <Input
            type="date"
            value={buildDay}
            aria-label="A day in the week to build"
            onChange={(event) => setBuildDay(event.target.value)}
          />
        </Field>

        {approvedIds.length === 0 ? null : (
          <Field
            label="Payment reference"
            hint="What the bank calls this run. Kept on each settlement."
          >
            <Input
              value={reference}
              aria-label="Payment reference"
              placeholder="e.g. ACH batch 4471"
              onChange={(event) => setReference(event.target.value)}
            />
          </Field>
        )}
      </FormGrid>

      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || !ready}
          onClick={() =>
            run(async () => {
              const result = await buildThisWeek(
                buildDay.trim() === '' ? {} : { day: buildDay.trim() },
              );

              if (!result.ok) {
                setProblem(result.error);
                return;
              }

              setSaid(
                buildDay.trim() === ''
                  ? 'Building the week that has just closed. Give it a moment.'
                  : `Building the week around ${buildDay.trim()}. Give it a moment.`,
              );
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
                const result = await exportPayRun(
                  periodStart === null ? {} : { periodStart },
                );

                if (!result.ok) {
                  setProblem(result.error);
                  return;
                }

                // Straight to a file: the rows never leave the browser, and
                // nothing of a carrier's pay run is written to disk by us.
                const url = URL.createObjectURL(
                  new Blob([result.data.csv], { type: 'text/csv' }),
                );
                const link = document.createElement('a');
                link.href = url;
                link.download = `pay-run-${periodStart ?? 'approved'}.csv`;
                link.click();
                URL.revokeObjectURL(url);

                setSaid('Downloaded. Give it to the bank, then mark them paid.');
              })
            }
          >
            Export for the bank
          </Button>
        )}

        {approvedIds.length === 0 ? null : (
          <Button
            disabled={pending || !ready}
            onClick={() =>
              run(async () => {
                const result = await markSettlementsPaid({
                  settlementIds: approvedIds,
                  reference,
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
