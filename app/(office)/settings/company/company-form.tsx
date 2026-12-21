'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Select } from '@/ui';
import { US_TIMEZONES } from '@/domain/facilities';
import { useHydrated } from '@/client/use-hydrated';
import { updateCompany } from '@/server/actions/companies-settings';

/**
 * The carrier's own details, including the two figures every profit estimate
 * leans on. They are called estimates everywhere they are shown, and this is
 * the one screen that says what they are made of.
 */
export type CompanyDraft = {
  name: string;
  mcNumber: string | null;
  dotNumber: string | null;
  timezone: string;
  driverPayCentsPerMile: number;
  fuelCentsPerMile: number;
  address: string | null;
  phone: string | null;
  billingEmail: string | null;
  weeklyDigest: boolean;
};

export function CompanyForm({ company }: { company: CompanyDraft }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState(company.name);
  const [address, setAddress] = useState(company.address ?? '');
  const [phone, setPhone] = useState(company.phone ?? '');
  const [billingEmail, setBillingEmail] = useState(company.billingEmail ?? '');
  const [mcNumber, setMcNumber] = useState(company.mcNumber ?? '');
  const [dotNumber, setDotNumber] = useState(company.dotNumber ?? '');
  const [timezone, setTimezone] = useState(company.timezone);
  const [driverPay, setDriverPay] = useState(String(company.driverPayCentsPerMile));
  const [fuel, setFuel] = useState(String(company.fuelCentsPerMile));
  const [digest, setDigest] = useState(company.weeklyDigest ? 'on' : 'off');

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);

  function save() {
    setError(null);
    setFieldErrors({});
    setSaved(false);

    startTransition(async () => {
      const result = await updateCompany({
        name,
        address,
        phone,
        billingEmail,
        mcNumber,
        dotNumber,
        timezone,
        driverPayCentsPerMile: driverPay,
        fuelCentsPerMile: fuel,
        weeklyDigest: digest === 'on',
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
  const general = Object.keys(fieldErrors).length === 0 ? error ?? undefined : undefined;

  return (
    <>
      <FormGrid>
        <Field label="Carrier name" error={first('name') ?? general}>
          <Input value={name} aria-label="Carrier name" onChange={(e) => setName(e.target.value)} />
        </Field>

        <Field label="Time zone" hint="Appointment times and pay weeks follow it." error={first('timezone')}>
          <Select value={timezone} aria-label="Time zone" onChange={(e) => setTimezone(e.target.value)}>
            {US_TIMEZONES.map((entry) => (
              <option key={entry.zone} value={entry.zone}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Address"
          hint="Printed at the top of every invoice."
          error={first('address')}
        >
          <Input
            value={address}
            aria-label="Address"
            placeholder="e.g. 1400 Poplar Avenue, Memphis, TN 38104"
            onChange={(event) => setAddress(event.target.value)}
          />
        </Field>

        <Field label="Phone" hint="Printed on every invoice." error={first('phone')}>
          <Input
            value={phone}
            aria-label="Phone"
            placeholder="e.g. (214) 555-0142"
            onChange={(event) => setPhone(event.target.value)}
          />
        </Field>

        <Field
          label="Invoice email"
          hint="Printed on every invoice, for the broker's questions about it."
          error={first('billingEmail')}
        >
          <Input
            value={billingEmail}
            aria-label="Invoice email"
            placeholder="billing@yourcompany.com"
            onChange={(event) => setBillingEmail(event.target.value)}
          />
        </Field>

        <Field label="MC number" error={first('mcNumber')}>
          <Input value={mcNumber} aria-label="MC number" onChange={(e) => setMcNumber(e.target.value)} />
        </Field>

        <Field label="USDOT number" error={first('dotNumber')}>
          <Input value={dotNumber} aria-label="USDOT number" onChange={(e) => setDotNumber(e.target.value)} />
        </Field>

        <Field
          label="Driver pay, cents a mile"
          hint="Used for the estimated profit on each load."
          error={first('driverPayCentsPerMile')}
        >
          <Input value={driverPay} aria-label="Driver pay in cents a mile" onChange={(e) => setDriverPay(e.target.value)} />
        </Field>

        <Field
          label="Fuel, cents a mile"
          hint="Used for the estimated fuel cost on each load."
          error={first('fuelCentsPerMile')}
        >
          <Input value={fuel} aria-label="Fuel in cents a mile" onChange={(e) => setFuel(e.target.value)} />
        </Field>

        <Field
          label="Monday digest"
          hint="Last week in numbers and the three things waiting, by email to every owner."
        >
          <Select
            value={digest}
            aria-label="Monday digest"
            onChange={(e) => setDigest(e.target.value)}
          >
            <option value="on">Send it</option>
            <option value="off">Do not send it</option>
          </Select>
        </Field>
      </FormGrid>

      <FormActions>
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : saved ? 'Saved' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
