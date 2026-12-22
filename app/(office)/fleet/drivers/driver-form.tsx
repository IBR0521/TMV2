'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import {
  DRIVER_STATUSES,
  DRIVER_TYPES,
  driverStatusLabel,
  driverTypeLabel,
  formatPhone,
} from '@/domain/fleet';
import type { DriverStatus, DriverType } from '@/domain/fleet';
import { useHydrated } from '@/client/use-hydrated';
import { saveDriver } from '@/server/actions/fleet';

/**
 * One form for a new driver and for editing one (CLAUDE.md rule 7). The only
 * difference is whether an id goes with it, and where it goes afterwards.
 */
export type DriverDraft = {
  id: string;
  name: string;
  phone: string | null;
  type: DriverType;
  status: DriverStatus;
  homeLocation: string | null;
};

export function DriverForm({
  driver,
  andAnother,
  canInvite = false,
}: {
  driver?: DriverDraft;
  /**
   * The owner, adding a new driver: offer to send them the driver app in the
   * same step. A driver typed in without it exists on the office's records
   * and nowhere else, and a carrier setting up had no way to know that.
   */
  canInvite?: boolean;
  /**
   * Setup adds several in a row, so there it clears the fields and stays put
   * instead of opening the driver that was just made. Everywhere else a new
   * driver opens, because the next thing you do is their paperwork.
   */
  andAnother?: () => void;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState(driver?.name ?? '');
  const [phone, setPhone] = useState(driver?.phone === null ? '' : formatPhone(driver?.phone ?? ''));
  const [type, setType] = useState<DriverType>(driver?.type ?? 'company');
  const [status, setStatus] = useState<DriverStatus>(driver?.status ?? 'active');
  const [homeLocation, setHomeLocation] = useState(driver?.homeLocation ?? '');
  const [appEmail, setAppEmail] = useState('');
  const [sentTo, setSentTo] = useState<{ email: string; emailed: boolean } | null>(null);
  const offerApp = driver === undefined && canInvite;

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function save() {
    setError(null);
    setFieldErrors({});
    setSentTo(null);
    startTransition(async () => {
      const result = await saveDriver({
        id: driver?.id,
        name,
        phone,
        type,
        status,
        homeLocation,
        appEmail: offerApp ? appEmail : undefined,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      if (driver !== undefined) {
        router.refresh();
      } else if (andAnother !== undefined) {
        setName('');
        setPhone('');
        setType('company');
        setStatus('active');
        setHomeLocation('');
        setAppEmail('');
        setSentTo(result.data.invited);
        andAnother();
      } else {
        router.push(`/fleet/drivers/${result.data.driverId}`);
      }
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  // The kit has no form-level error line, so a problem about the whole form
  // (rather than one field) is shown on the first field, as the team form does.
  const general = Object.keys(fieldErrors).length === 0 ? error ?? undefined : undefined;

  return (
    <>
      {sentTo === null ? null : (
        <Notice label={sentTo.emailed ? 'Invite sent' : 'Invite ready'}>
          {sentTo.emailed
            ? `The driver app link went to ${sentTo.email}. It is also on their page in Fleet, to copy into a text.`
            : `Copy the driver app link for ${sentTo.email} from their page in Fleet and text it to them.`}
        </Notice>
      )}
      <FormGrid>
        <Field label="Name" error={first('name') ?? general}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Full name"
            aria-label="Driver name"
          />
        </Field>

        <Field label="Phone" hint="The number dispatch actually calls." error={first('phone')}>
          <Input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="e.g. (214) 555-0142"
            aria-label="Phone"
          />
        </Field>

        <Field label="Type" error={first('type')}>
          <Select
            value={type}
            aria-label="Driver type"
            onChange={(event) => setType(event.target.value as DriverType)}
          >
            {DRIVER_TYPES.map((value) => (
              <option key={value} value={value}>
                {driverTypeLabel(value)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Status" error={first('status')}>
          <Select
            value={status}
            aria-label="Status"
            onChange={(event) => setStatus(event.target.value as DriverStatus)}
          >
            {DRIVER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {driverStatusLabel(value)}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Home"
          hint="Where they go home between loads."
          error={first('homeLocation')}
        >
          <Input
            value={homeLocation}
            onChange={(event) => setHomeLocation(event.target.value)}
            placeholder="City, state"
            aria-label="Home location"
          />
        </Field>

        {offerApp ? (
          <Field
            label="Email for the driver app"
            hint="We email them a link to the app. Leave empty to send it later from their page."
            error={first('appEmail')}
          >
            <Input
              type="email"
              value={appEmail}
              onChange={(event) => setAppEmail(event.target.value)}
              placeholder="driver@example.com"
              aria-label="Email for the driver app"
            />
          </Field>
        ) : null}
      </FormGrid>

      <FormActions>
      {/* In setup there is nothing to cancel back to — Cancel here would
          walk somebody out of the wizard into Fleet — and the one primary
          button on that screen is the step forward, not this (CLAUDE.md
          rule 7). */}
        {andAnother === undefined ? <Button href="/fleet">Cancel</Button> : null}
        <Button
          variant={andAnother === undefined ? 'primary' : undefined}
          disabled={pending || !ready}
          onClick={save}
        >
          {pending ? 'Saving' : driver === undefined ? 'Add driver' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
