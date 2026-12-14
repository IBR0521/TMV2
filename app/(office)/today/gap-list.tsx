'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ListRow } from '@/ui';
import { invoiceLoad } from '@/server/actions/billing';
import type { Gap } from '@/server/services/gaps';

/**
 * The gaps on Today: work nobody did. Each row has the one button that does
 * the job, and leaves by itself once the job is done. There is nothing to
 * dismiss: a gap that is still open is still true.
 */
export function GapList({ rows, firstIsPrimary }: { rows: Gap[]; firstIsPrimary: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function createInvoice(loadId: string) {
    setError(null);
    startTransition(async () => {
      const result = await invoiceLoad({ loadId });
      if (!result.ok) {
        setError(result.error ?? 'The invoice could not be made.');
        return;
      }
      router.push(`/billing/invoices/${result.data.invoiceId}`);
    });
  }

  return (
    <>
      {error ? <ListRow label="Problem" title={error} /> : null}
      {rows.map((gap, index) => {
        const variant = firstIsPrimary && index === 0 ? 'primary' : 'secondary';
        const { action } = gap;
        return (
          <ListRow
            key={gap.key}
            label={gap.label}
            title={`${gap.title} · ${gap.detail}`}
            action={
              action.kind === 'link' ? (
                <Button size="sm" variant={variant} href={action.href}>
                  {action.label}
                </Button>
              ) : (
                <Button size="sm" variant={variant} disabled={pending} onClick={() => createInvoice(action.loadId)}>
                  {action.label}
                </Button>
              )
            }
          />
        );
      })}
    </>
  );
}
