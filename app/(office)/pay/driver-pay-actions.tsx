'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, Notice, StatusChip, Textarea } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { openMyStatement, questionMyPay } from '@/server/actions/driver-pay';

/** The statement PDF, signed through the driver's own session (app/d/pay does the same). */
export function OpenStatement({ settlementId }: { settlementId: string }) {
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <>
      <Button
        variant="primary"
        disabled={pending || !ready}
        onClick={() => {
          // Opened before the await: a browser blocks a window opened after one.
          const tab = window.open('', '_blank');
          startTransition(async () => {
            const result = await openMyStatement({ settlementId });
            if (!result.ok) {
              tab?.close();
              setProblem(result.error);
              return;
            }
            if (tab === null) window.location.href = result.data.url;
            else tab.location.href = result.data.url;
          });
        }}
      >
        {pending ? 'Opening' : 'Open statement'}
      </Button>
      {problem === null ? null : (
        <Notice tone="warning" label="Not opened">
          {problem}
        </Notice>
      )}
    </>
  );
}

/**
 * "Question this" on one line. It never changes a figure: it puts the driver's
 * words in front of accounting, and a correction goes on next week.
 */
export function QuestionLine({ lineId, asked }: { lineId: string; asked: boolean }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  if (asked) return <StatusChip tone="idle">You asked about this</StatusChip>;

  if (!open) {
    return (
      <Button size="sm" disabled={!ready} onClick={() => setOpen(true)}>
        Question this
      </Button>
    );
  }

  return (
    <>
      <Field label="What looks wrong" error={problem ?? undefined}>
        <Textarea
          rows={3}
          value={note}
          aria-label="What looks wrong"
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
      <FormActions>
        <Button
          size="sm"
          disabled={pending || !ready}
          onClick={() =>
            startTransition(async () => {
              setProblem(null);
              const result = await questionMyPay({ lineId, note });
              if (!result.ok) {
                setProblem(result.error);
                return;
              }
              setOpen(false);
              router.refresh();
            })
          }
        >
          {pending ? 'Sending' : 'Send it'}
        </Button>
        <Button size="sm" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </FormActions>
    </>
  );
}
