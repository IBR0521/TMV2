'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { sendInvoice, voidInvoice } from '@/server/actions/billing';

/**
 * Sending an invoice, and voiding one.
 *
 * Sending is the next step for the record on screen, so it is the one primary
 * button here. Voiding asks for a reason and keeps the invoice: a financial
 * record is voided, never deleted (CLAUDE.md rule 2), and "why" is the part
 * somebody will want in six months.
 */
export function InvoiceActions({
  invoiceId,
  status,
  blockedReason,
}: {
  invoiceId: string;
  status: string;
  blockedReason: string | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [error, setError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');

  function send() {
    setError(null);
    startTransition(async () => {
      const result = await sendInvoice({ invoiceId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function cancel() {
    setError(null);
    startTransition(async () => {
      const result = await voidInvoice({ invoiceId, reason });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setVoiding(false);
      setReason('');
      router.refresh();
    });
  }

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not done">
          {error}
        </Notice>
      )}

      {!voiding ? null : (
        <>
          <FormGrid columns={1}>
            <Field label="Why is it void" hint="Kept on the record for good.">
              <Input
                value={reason}
                aria-label="Why is it void"
                placeholder="Billed on the wrong load"
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          </FormGrid>

          <FormActions>
            <Button disabled={pending} onClick={() => setVoiding(false)}>
              Keep it
            </Button>
            <Button disabled={pending || !ready || reason.trim() === ''} onClick={cancel}>
              {pending ? 'Voiding' : 'Void it'}
            </Button>
          </FormActions>
        </>
      )}

      {voiding || status === 'void' ? null : (
        <FormActions>
          {status === 'draft' ? (
            <Button variant="ghost" disabled={pending} onClick={() => setVoiding(true)}>
              Void
            </Button>
          ) : null}

          {status === 'draft' ? (
            <Button
              variant="primary"
              disabled={pending || !ready || blockedReason !== null}
              onClick={send}
            >
              {pending ? 'Sending' : 'Send it'}
            </Button>
          ) : null}
        </FormActions>
      )}
    </>
  );
}
