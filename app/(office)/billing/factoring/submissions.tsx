'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Amount, Button, Cell, CellGroup, CellLabel, AmountRow, Notice, SplitRow, StatusChip } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { moveSubmission } from '@/server/actions/factoring';
import type { Submission } from '@/server/services/factoring';

/**
 * What is sitting with the factor.
 *
 * The three figures are what the carrier reconciles against the factor's
 * statement, so they are shown per invoice rather than totalled away. The
 * status is moved by hand because the factor tells the carrier by email or on
 * a portal, and guessing it would be worse than asking.
 */
export function Submissions({ rows }: { rows: Submission[] }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function move(submissionId: string, to: 'advanced' | 'reserve_released' | 'charged_back') {
    setError(null);
    startTransition(async () => {
      const result = await moveSubmission({ submissionId, to, note: '' });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not updated">
          {error}
        </Notice>
      )}

      {rows.map((row) => (
        <div key={row.id}>
          <SplitRow
            title={`Invoice ${row.invoiceNumber}`}
            subtitle={`${row.factorName} · ${row.statusLabel}`}
            value={<Amount cents={row.totalCents} />}
            valueSub={
              row.status === 'charged_back' ? (
                <StatusChip tone="warning" dot>
                  Charged back
                </StatusChip>
              ) : undefined
            }
          />

          <CellGroup>
            <Cell basis="sm">
              <CellLabel>What they paid</CellLabel>
              <AmountRow label="Advance" cents={row.advanceCents} />
              <AmountRow label="Holding" cents={row.reserveCents} />
              <AmountRow label="Fee" cents={row.feeCents} />
              <AmountRow label="Still to come" cents={row.reserveCents - row.feeCents} total />
            </Cell>

            <Cell basis="sm">
              <CellLabel>Where it is up to</CellLabel>
              {row.status === 'submitted' ? (
                <Button size="sm" disabled={pending || !ready} onClick={() => move(row.id, 'advanced')}>
                  They advanced it
                </Button>
              ) : null}

              {row.status === 'advanced' ? (
                <Button
                  size="sm"
                  disabled={pending || !ready}
                  onClick={() => move(row.id, 'reserve_released')}
                >
                  They released the reserve
                </Button>
              ) : null}

              {row.status === 'submitted' || row.status === 'advanced' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending || !ready}
                  onClick={() => move(row.id, 'charged_back')}
                >
                  They charged it back
                </Button>
              ) : null}
            </Cell>
          </CellGroup>
        </div>
      ))}
    </>
  );
}
