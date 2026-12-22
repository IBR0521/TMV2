'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, EmptyState, Field, FormActions, FormGrid, Input, ListRow, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { inviteDriverToApp } from '@/server/actions/team';
import type { DriverAccess } from '@/server/services/team';

/**
 * Whether this driver has the app on their phone.
 *
 * A driver row and a login are two different things, and this is the one place
 * they are joined: accepting the link written here is what lets the driver app
 * know whose loads to show. Until somebody sends it, the driver exists on the
 * office's records and nowhere else.
 *
 * The link is emailed to the driver, and also shown here to copy into a text
 * message, which is how a dispatcher reaches a driver as often as not.
 */
export function AppAccess({ driverId, access }: { driverId: string; access: DriverAccess }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function send() {
    setError(null);
    startTransition(async () => {
      const result = await inviteDriverToApp({ driverId, email });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEmail('');
      router.refresh();
    });
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Copying failed. Select the link and copy it by hand.');
    }
  }

  if (access.signedIn !== null) {
    return (
      <ListRow
        label="Has the app"
        title={`${access.signedIn.name} · ${access.signedIn.email}`}
      />
    );
  }

  if (access.invitation !== null) {
    const invitation = access.invitation;
    return (
      <>
        {error === null ? null : (
          <Notice tone="warning" label="Problem">
            {error}
          </Notice>
        )}
        <ListRow
          label={`Invited · link expires ${new Date(invitation.expiresAt).toLocaleDateString(
            'en-US',
            { month: 'short', day: 'numeric' },
          )}`}
          title={`${invitation.email} · ${invitation.link}`}
          action={
            <Button size="sm" disabled={!ready} onClick={() => void copy(invitation.link)}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <EmptyState
        title="Not on the app yet"
        hint="Send a link and they can record their own arrivals, departures and paperwork."
      />

      {error === null ? null : (
        <Notice tone="warning" label="Not sent">
          {error}
        </Notice>
      )}

      <FormGrid columns={1}>
        <Field label="Their email" hint="We email them the link. It only works for this address.">
          <Input
            type="email"
            value={email}
            aria-label="Their email"
            placeholder="driver@example.com"
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button disabled={pending || !ready || email.trim() === ''} onClick={send}>
          {pending ? 'Sending' : 'Invite to the app'}
        </Button>
      </FormActions>
    </>
  );
}
