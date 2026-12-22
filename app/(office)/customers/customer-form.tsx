'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Select } from '@/ui';
import {
  CUSTOMER_TYPES,
  SEND_MODES,
  customerTypeLabel,
  sendModeLabel,
} from '@/domain/customers';
import type { CustomerType, SendMode } from '@/domain/customers';
import { useHydrated } from '@/client/use-hydrated';
import { saveCustomer } from '@/server/actions/customers';

/** One form for a new customer and for editing one (CLAUDE.md rule 7). */
export type CustomerDraft = {
  id: string;
  name: string;
  type: CustomerType;
  mcNumber: string | null;
  billingEmail: string | null;
  address: string | null;
  paymentTermsDays: number | null;
  sendMode: SendMode;
};

export function CustomerForm({ customer }: { customer?: CustomerDraft }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState(customer?.name ?? '');
  const [type, setType] = useState<CustomerType>(customer?.type ?? 'broker');
  const [mcNumber, setMcNumber] = useState(customer?.mcNumber ?? '');
  const [billingEmail, setBillingEmail] = useState(customer?.billingEmail ?? '');
  const [address, setAddress] = useState(customer?.address ?? '');
  // Empty is the usual case: the carrier's default in Settings → Invoicing
  // answers for a customer who never negotiated their own terms.
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    customer?.paymentTermsDays === null || customer?.paymentTermsDays === undefined
      ? ''
      : String(customer.paymentTermsDays),
  );
  const [sendMode, setSendMode] = useState<SendMode>(customer?.sendMode ?? 'email');

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function save() {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await saveCustomer({
        id: customer?.id,
        name,
        type,
        mcNumber,
        billingEmail,
        address,
        paymentTermsDays,
        sendMode,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      if (customer === undefined) {
        router.push(`/customers/${result.data.customerId}`);
      } else {
        router.refresh();
      }
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const general = Object.keys(fieldErrors).length === 0 ? error ?? undefined : undefined;

  return (
    <>
      <FormGrid>
        <Field label="Name" error={first('name') ?? general}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Their name, as on the rate con"
            aria-label="Customer name"
          />
        </Field>

        <Field label="Type" error={first('type')}>
          <Select
            value={type}
            aria-label="Customer type"
            onChange={(event) => setType(event.target.value as CustomerType)}
          >
            {CUSTOMER_TYPES.map((value) => (
              <option key={value} value={value}>
                {customerTypeLabel(value)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="MC number" hint="Brokers only. Digits are enough." error={first('mcNumber')}>
          <Input
            value={mcNumber}
            onChange={(event) => setMcNumber(event.target.value)}
            placeholder="e.g. 883102"
            aria-label="MC number"
          />
        </Field>

        <Field
          label="Billing email"
          hint="Where invoices are sent."
          error={first('billingEmail')}
        >
          <Input
            value={billingEmail}
            onChange={(event) => setBillingEmail(event.target.value)}
            placeholder="ap@broker.com"
            aria-label="Billing email"
          />
        </Field>

        <Field
          label="Billing address"
          hint="Printed under Bill to on invoices. Use the one on their rate con."
          error={first('address')}
        >
          <Input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="e.g. PO Box 1290, Dallas, TX 75201"
            aria-label="Billing address"
          />
        </Field>

        <Field
          label="Payment terms"
          hint="Days, or empty for your own default. 0 means due on receipt."
          error={first('paymentTermsDays')}
        >
          <Input
            value={paymentTermsDays}
            onChange={(event) => setPaymentTermsDays(event.target.value)}
            placeholder="Your default"
            aria-label="Payment terms in days"
          />
        </Field>

        <Field label="How they get the invoice" error={first('sendMode')}>
          <Select
            value={sendMode}
            aria-label="How they get the invoice"
            onChange={(event) => setSendMode(event.target.value as SendMode)}
          >
            {SEND_MODES.map((value) => (
              <option key={value} value={value}>
                {sendModeLabel(value)}
              </option>
            ))}
          </Select>
        </Field>
      </FormGrid>

      <FormActions>
        <Button href="/customers">Cancel</Button>
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : customer === undefined ? 'Add customer' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
