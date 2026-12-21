'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, ListRow, Notice, StatusChip } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { archiveFactor, saveFactor } from '@/server/actions/factoring';
import type { Factor } from '@/server/services/factoring';

/**
 * The carrier's factoring companies.
 *
 * Rates are typed as percentages, because that is how they are written in a
 * factoring agreement, and kept as basis points. A set of rates that would
 * leave the carrier owing money on every invoice is called out rather than
 * saved quietly: it is almost always a digit in the wrong place.
 */
export function Factors({ factors }: { factors: Factor[] }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [advance, setAdvance] = useState('90');
  const [fee, setFee] = useState('3');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function add() {
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await saveFactor({
        name,
        submissionEmail: email,
        advanceRate: advance,
        feeRate: fee,
        notes: '',
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      setName('');
      setEmail('');
      router.refresh();
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  return (
    <>
      {factors.map((factor) => (
        <ListRow
          key={factor.id}
          label={factor.rates}
          title={`${factor.name}${factor.submissionEmail === null ? '' : ` · ${factor.submissionEmail}`}`}
          action={
            <>
              {factor.problem === null ? null : (
                <StatusChip tone="warning" dot>
                  Check the rates
                </StatusChip>
              )}
              <Button
                size="sm"
                disabled={pending || !ready}
                onClick={() =>
                  startTransition(async () => {
                    await archiveFactor({ factorId: factor.id });
                    router.refresh();
                  })
                }
              >
                Remove
              </Button>
            </>
          }
        />
      ))}

      {error === null ? null : (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      )}

      <FormGrid columns={2}>
        <Field label="Factoring company" error={first('name')}>
          <Input
            value={name}
            aria-label="Factoring company"
            placeholder="The factoring company"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <Field label="Where to send invoices" error={first('submissionEmail')}>
          <Input
            type="email"
            value={email}
            aria-label="Where to send invoices"
            placeholder="funding@factor.com"
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>

        <Field label="Advance" hint="What they pay straight away." error={first('advanceRate')}>
          <Input
            value={advance}
            inputMode="decimal"
            aria-label="Advance"
            onChange={(event) => setAdvance(event.target.value)}
          />
        </Field>

        <Field label="Fee" hint="Taken out of the reserve." error={first('feeRate')}>
          <Input
            value={fee}
            inputMode="decimal"
            aria-label="Fee"
            onChange={(event) => setFee(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button disabled={pending || !ready || name.trim() === ''} onClick={add}>
          {pending ? 'Saving' : 'Add the factor'}
        </Button>
      </FormActions>
    </>
  );
}
