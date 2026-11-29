'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Select,
  SplitRow,
  StatusChip,
} from '@/ui';
import { photoKindLabel, type PhotoKind } from '@/domain/photo';
import { useHydrated } from '@/client/use-hydrated';
import { saveInvoicingSettings } from '@/server/actions/invoicing-settings';
import type { InvoicingSettings } from '@/server/services/invoicing-settings';

/**
 * What a carrier decides about their own invoices.
 *
 * Numbering, terms, tax and which documents an invoice cannot go out
 * without. Tax is off by default because most US freight has none, and the
 * tax-inclusive switch says in words what it does — it is the setting that
 * made every figure in v1 disagree with itself.
 */
export function InvoicingForm({
  settings,
  requirable,
}: {
  settings: InvoicingSettings;
  requirable: PhotoKind[];
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [prefix, setPrefix] = useState(settings.prefix);
  const [nextNumber, setNextNumber] = useState(String(settings.nextNumber));
  const [terms, setTerms] = useState(String(settings.defaultTermsDays));
  const [taxEnabled, setTaxEnabled] = useState(settings.tax.enabled);
  const [taxRate, setTaxRate] = useState(String(settings.tax.rate));
  const [taxName, setTaxName] = useState(settings.tax.name);
  const [taxInclusive, setTaxInclusive] = useState(settings.tax.inclusive);
  const [requires, setRequires] = useState<PhotoKind[]>(settings.requires);

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);

  function toggle(kind: PhotoKind) {
    setRequires((current) =>
      current.includes(kind) ? current.filter((entry) => entry !== kind) : [...current, kind],
    );
  }

  function save() {
    setError(null);
    setFieldErrors({});
    setSaved(false);

    startTransition(async () => {
      const result = await saveInvoicingSettings({
        prefix,
        nextNumber,
        defaultTermsDays: terms,
        taxEnabled,
        taxRate,
        taxName,
        taxInclusive,
        requires,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      setSaved(true);
      router.refresh();
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      )}

      {!saved ? null : <Notice label="Saved">Invoices from now on use these.</Notice>}

      <FormGrid columns={3}>
        <Field label="Invoice prefix" hint="Goes in front of every number." error={first('prefix')}>
          <Input
            value={prefix}
            aria-label="Invoice prefix"
            placeholder="INV-"
            onChange={(event) => setPrefix(event.target.value)}
          />
        </Field>

        <Field
          label="Next invoice number"
          hint="Only ever moves forward."
          error={first('nextNumber')}
        >
          <Input
            value={nextNumber}
            inputMode="numeric"
            aria-label="Next invoice number"
            onChange={(event) => setNextNumber(event.target.value)}
          />
        </Field>

        <Field
          label="Payment terms"
          hint="Days, for a customer with none of their own."
          error={first('defaultTermsDays')}
        >
          <Input
            value={terms}
            inputMode="numeric"
            aria-label="Payment terms"
            onChange={(event) => setTerms(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormGrid columns={3}>
        <Field label="Charge tax" hint="Most US freight has none.">
          <Select
            value={taxEnabled ? 'yes' : 'no'}
            aria-label="Charge tax"
            onChange={(event) => setTaxEnabled(event.target.value === 'yes')}
          >
            <option value="no">No tax</option>
            <option value="yes">Charge tax</option>
          </Select>
        </Field>

        <Field label="What it is called" error={first('taxName')}>
          <Input
            value={taxName}
            aria-label="What it is called"
            disabled={!taxEnabled}
            onChange={(event) => setTaxName(event.target.value)}
          />
        </Field>

        <Field label="Rate" hint="A percentage." error={first('taxRate')}>
          <Input
            value={taxRate}
            inputMode="decimal"
            aria-label="Rate"
            disabled={!taxEnabled}
            onChange={(event) => setTaxRate(event.target.value)}
          />
        </Field>

        <Field
          label="Are your rates tax inclusive"
          hint="Yes means the figures on a load already contain it."
        >
          <Select
            value={taxInclusive ? 'yes' : 'no'}
            aria-label="Are your rates tax inclusive"
            disabled={!taxEnabled}
            onChange={(event) => setTaxInclusive(event.target.value === 'yes')}
          >
            <option value="no">No, tax is added on top</option>
            <option value="yes">Yes, it is already in the rate</option>
          </Select>
        </Field>
      </FormGrid>

      {requirable.map((kind) => (
        <SplitRow
          key={kind}
          title={photoKindLabel(kind)}
          subtitle={
            requires.includes(kind)
              ? 'An invoice cannot be sent without it'
              : 'Listed when missing, but does not stop the invoice'
          }
          value={
            <Button size="sm" disabled={!ready} onClick={() => toggle(kind)}>
              {requires.includes(kind) ? 'Stop requiring it' : 'Require it'}
            </Button>
          }
          valueSub={
            requires.includes(kind) ? <StatusChip tone="idle">Required</StatusChip> : undefined
          }
        />
      ))}

      <FormActions>
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
