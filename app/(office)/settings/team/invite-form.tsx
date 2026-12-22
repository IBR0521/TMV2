'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { inviteMember } from '@/server/actions/team';
import type { DriverChoice } from '@/server/services/team';

/** Says "someone new" in the driver list: accepting makes a driver for them. */
const NEW_DRIVER = '';

/**
 * The one primary button on this screen: Invite.
 *
 * Inviting a driver asks which driver it is. Before, it could not, and a
 * carrier who had typed Amon into Fleet during setup and then invited him
 * here ended up with two Amons: the one with the history and the one with
 * the login.
 */
export function InviteForm({ drivers }: { drivers: DriverChoice[] }) {
  const router = useRouter();
  const ready = useHydrated();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'dispatcher' | 'accounting' | 'driver'>('dispatcher');
  const [driverId, setDriverId] = useState<string>(drivers[0]?.id ?? NEW_DRIVER);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<{ email: string; emailed: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function invite() {
    setError(null);
    setSentTo(null);
    startTransition(async () => {
      const result = await inviteMember({
        email,
        role,
        driverId: role === 'driver' && driverId !== NEW_DRIVER ? driverId : undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSentTo({ email: result.data.email, emailed: result.data.emailed });
      setEmail('');
      router.refresh();
    });
  }

  return (
    <>
      {sentTo === null ? null : (
        <Notice label={sentTo.emailed ? 'Invite sent' : 'Invite ready'}>
          {sentTo.emailed
            ? `The link went to ${sentTo.email}. It is also below, to copy into a text.`
            : `Copy the link for ${sentTo.email} below and send it to them.`}
        </Notice>
      )}
      <FormGrid>
        <Field label="Email" error={error ?? undefined}>
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@carrier.com"
            aria-label="Email to invite"
          />
        </Field>
        <Field label="Role">
          <Select
            value={role}
            aria-label="Role"
            onChange={(event) => setRole(event.target.value as typeof role)}
          >
            <option value="dispatcher">Dispatcher</option>
            <option value="accounting">Accounting</option>
            <option value="driver">Driver</option>
          </Select>
        </Field>
        {role === 'driver' ? (
          <Field
            label="Which driver"
            hint="Drivers in Fleet who don't have the app yet. Pick theirs so their loads and pay stay with them."
          >
            <Select
              value={driverId}
              aria-label="Which driver"
              onChange={(event) => setDriverId(event.target.value)}
            >
              {drivers.map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name}
                </option>
              ))}
              <option value={NEW_DRIVER}>Someone new (adds a driver to Fleet)</option>
            </Select>
          </Field>
        ) : null}
      </FormGrid>

      <FormActions>
        <Button variant="primary" disabled={pending || !ready} onClick={invite}>
          {pending ? 'Inviting' : 'Invite'}
        </Button>
      </FormActions>
    </>
  );
}
