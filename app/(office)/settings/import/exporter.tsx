'use client';

import { useState, useTransition } from 'react';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { exportForQuickbooks } from '@/server/actions/exports';

const KINDS = [
  { value: 'iif', label: 'Everything, for QuickBooks Desktop (.iif)' },
  { value: 'invoices', label: 'Invoices (.csv)' },
  { value: 'payments', label: 'Payments (.csv)' },
  { value: 'expenses', label: 'Costs (.csv)' },
] as const;

/**
 * Taking the books away (docs/spec/screens.md, row 29).
 *
 * A window and a shape, and the file downloads. Nothing is sent anywhere:
 * TruckMates does not talk to QuickBooks, so what leaves here leaves through
 * the carrier's own hands.
 */
export function Exporter({ from, to }: { from: string; to: string }) {
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('iif');
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);

  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  function save() {
    setProblem(null);
    setSaid(null);

    startTransition(async () => {
      const result = await exportForQuickbooks({ kind, from: start, to: end });

      if (!result.ok) {
        setProblem(result.error);
        return;
      }

      const { filename, mime, body, count } = result.data;

      const url = URL.createObjectURL(new Blob([body], { type: mime }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);

      setSaid(
        count === 0
          ? 'Nothing in that window, so the file is empty.'
          : `${count} ${count === 1 ? 'transaction' : 'transactions'} in ${filename}.`,
      );
    });
  }

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not exported">
          {problem}
        </Notice>
      )}
      {said === null ? null : <Notice label="Downloaded">{said}</Notice>}

      <FormGrid columns={3}>
        <Field label="What to take" hint="IIF holds all three at once.">
          <Select
            value={kind}
            aria-label="What to take"
            onChange={(event) =>
              setKind(event.target.value as (typeof KINDS)[number]['value'])
            }
          >
            {KINDS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="From">
          <Input
            value={start}
            aria-label="From"
            type="date"
            placeholder={from}
            onChange={(event) => setStart(event.target.value)}
          />
        </Field>

        <Field label="To">
          <Input
            value={end}
            aria-label="To"
            type="date"
            placeholder={to}
            onChange={(event) => setEnd(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button disabled={pending || !ready} onClick={save}>
          {pending ? 'Building' : 'Download'}
        </Button>
      </FormActions>
    </>
  );
}
