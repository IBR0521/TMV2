'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { openPacket, rebuildPacket, sendInvoice, voidInvoice } from '@/server/actions/billing';
import { submitToFactor } from '@/server/actions/factoring';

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
  hasPacket,
  factors,
  factored,
}: {
  invoiceId: string;
  status: string;
  blockedReason: string | null;
  hasPacket: boolean;
  factors: { id: string; name: string }[];
  factored: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [error, setError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const [factorId, setFactorId] = useState(factors[0]?.id ?? '');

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

  async function open() {
    setError(null);

    // The tab is opened on the click itself, before the await: a browser only
    // allows a pop-up while it can still see the gesture that asked for it.
    const tab = window.open('', '_blank');
    if (tab !== null) tab.opener = null;

    const result = await openPacket({ invoiceId });

    if (!result.ok) {
      tab?.close();
      setError(result.error);
      return;
    }

    if (tab === null) window.location.assign(result.data.url);
    else tab.location.replace(result.data.url);
  }

  function rebuild() {
    setError(null);
    startTransition(async () => {
      const result = await rebuildPacket({ invoiceId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  /**
   * The packet goes to the factor rather than the broker, which is the point
   * of factoring: they pay, and then they chase.
   */
  function factor() {
    setError(null);
    startTransition(async () => {
      const result = await submitToFactor({ invoiceId, factorId });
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
                placeholder="e.g. Billed on the wrong load"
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

      {voiding || status === 'void' || factored || factors.length === 0 ? null : (
        <FormGrid columns={2}>
          <Field label="Send it to a factor" hint="They pay most of it now and chase the broker.">
            <Select
              value={factorId}
              aria-label="Send it to a factor"
              onChange={(event) => setFactorId(event.target.value)}
            >
              {factors.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label=" ">
            <Button
              disabled={pending || !ready || factorId === '' || blockedReason !== null}
              onClick={factor}
            >
              {pending ? 'Sending' : 'Send to the factor'}
            </Button>
          </Field>
        </FormGrid>
      )}

      {voiding || status === 'void' ? null : (
        <FormActions>
          {!hasPacket ? null : (
            <Button variant="ghost" disabled={!ready} onClick={() => void open()}>
              Open the packet
            </Button>
          )}

          {/* After sending too: the charges are fixed by then, but a POD can
              turn up late, the carrier's details can be filled in, and the
              broker may ask for the packet again. */}
          {!hasPacket && status !== 'draft' ? null : (
            <Button variant="ghost" disabled={pending || !ready} onClick={rebuild}>
              Build it again
            </Button>
          )}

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
