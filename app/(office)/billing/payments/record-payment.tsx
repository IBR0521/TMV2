'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Select,
  SplitRow,
} from '@/ui';
import { formatMoney } from '@/ui';
import { parseMoneyToCents } from '@/domain/load';
import { useHydrated } from '@/client/use-hydrated';
import { recordPayment } from '@/server/actions/billing';
import type { InvoiceRow } from '@/server/services/billing';
import { dayWords } from '@/domain/time';

/**
 * One cheque, recorded once and split across the invoices it covers.
 *
 * docs/spec/screens.md, row 8: "Record a check once and split it across
 * invoices." The split fills itself in as invoices are ticked — oldest first,
 * as much as each is owed, until the cheque runs out — and every figure stays
 * editable, because a broker who short-pays one invoice and overpays another
 * is a Tuesday.
 */
const METHODS = [
  { value: 'check', label: 'Check' },
  { value: 'ach', label: 'ACH' },
  { value: 'wire', label: 'Wire' },
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'factoring', label: 'From the factor' },
  { value: 'other', label: 'Other' },
] as const;

type Method = (typeof METHODS)[number]['value'];

export function RecordPayment({
  invoices,
  customers,
  today,
}: {
  invoices: InvoiceRow[];
  customers: { id: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [customerId, setCustomerId] = useState('');
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(today);
  const [method, setMethod] = useState<Method>('check');
  const [reference, setReference] = useState('');
  const [split, setSplit] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const amountCents = parseMoneyToCents(amount) ?? 0;

  // Only what this customer owes, oldest first: that is the order a cheque
  // pays things off in unless somebody says otherwise.
  const theirs = useMemo(
    () =>
      invoices
        .filter((invoice) => customerId === '' || invoice.customerId === customerId)
        .filter((invoice) => invoice.balanceCents > 0)
        .sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
    [invoices, customerId],
  );

  const splitCents = Object.values(split).reduce(
    (total, raw) => total + (parseMoneyToCents(raw) ?? 0),
    0,
  );
  const leftToSplit = amountCents - splitCents;

  /** Tick an invoice: fill it with as much as is left, up to what it is owed. */
  function toggle(invoice: InvoiceRow) {
    setSplit((current) => {
      if (current[invoice.id] !== undefined) {
        const { [invoice.id]: _removed, ...rest } = current;
        return rest;
      }

      const already = Object.entries(current).reduce(
        (total, [, raw]) => total + (parseMoneyToCents(raw) ?? 0),
        0,
      );
      const take = Math.max(0, Math.min(invoice.balanceCents, amountCents - already));

      return { ...current, [invoice.id]: (take / 100).toFixed(2) };
    });
  }

  function save() {
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await recordPayment({
        customerId,
        amount,
        receivedOn,
        method,
        reference,
        notes: '',
        allocations: Object.entries(split).map(([invoiceId, value]) => ({
          invoiceId,
          amount: value,
        })),
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      setAmount('');
      setReference('');
      setSplit({});
      router.refresh();
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not recorded">
          {error}
        </Notice>
      )}

      <FormGrid columns={3}>
        <Field label="From" error={first('customerId')}>
          <Select
            value={customerId}
            aria-label="From"
            onChange={(event) => {
              setCustomerId(event.target.value);
              setSplit({});
            }}
          >
            <option value="">Anybody</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Amount" error={first('amount')}>
          <Input
            value={amount}
            inputMode="decimal"
            aria-label="Amount"
            placeholder="0.00"
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>

        <Field label="Received" error={first('receivedOn')}>
          <Input
            type="date"
            value={receivedOn}
            aria-label="Received"
            onChange={(event) => setReceivedOn(event.target.value)}
          />
        </Field>

        <Field label="How" error={first('method')}>
          <Select
            value={method}
            aria-label="How"
            onChange={(event) => setMethod(event.target.value as Method)}
          >
            {METHODS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Reference" hint="The check number, or the ACH trace." error={first('reference')}>
          <Input
            value={reference}
            aria-label="Reference"
            placeholder="e.g. 104872"
            onChange={(event) => setReference(event.target.value)}
          />
        </Field>

        <Field
          label="Left to split"
          hint={leftToSplit < 0 ? 'That is more than the payment.' : 'Tick the invoices it covers.'}
          uncertain={leftToSplit < 0}
        >
          <Input value={formatMoney(leftToSplit)} readOnly aria-label="Left to split" />
        </Field>
      </FormGrid>

      {theirs.map((invoice) => (
        <SplitRow
          key={invoice.id}
          title={invoice.invoiceNumber}
          subtitle={`${invoice.customerName ?? 'No customer'} · due ${dayWords(invoice.dueOn)} · ${formatMoney(invoice.balanceCents)} left`}
          value={
            split[invoice.id] === undefined ? (
              <Button size="sm" disabled={!ready} onClick={() => toggle(invoice)}>
                Put it on this
              </Button>
            ) : (
              <Input
                value={split[invoice.id]}
                inputMode="decimal"
                aria-label={`Amount for ${invoice.invoiceNumber}`}
                onChange={(event) =>
                  setSplit((current) => ({ ...current, [invoice.id]: event.target.value }))
                }
              />
            )
          }
          valueSub={
            split[invoice.id] === undefined ? undefined : (
              <Button size="sm" variant="ghost" disabled={!ready} onClick={() => toggle(invoice)}>
                Take it off
              </Button>
            )
          }
        />
      ))}

      <FormActions>
        <Button
          variant="primary"
          disabled={pending || !ready || amountCents <= 0 || leftToSplit < 0}
          onClick={save}
        >
          {pending ? 'Recording' : <>Record <Amount cents={amountCents} /></>}
        </Button>
      </FormActions>
    </>
  );
}
