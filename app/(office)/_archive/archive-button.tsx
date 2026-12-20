'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { Button, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { archiveRecord } from '@/server/actions/archive';
import type { Archivable } from '@/server/services/archive';

/**
 * Archiving, not deleting (CLAUDE.md rule 2): the record leaves every list and
 * picker — a driver can no longer sign in — and stays on every load, invoice
 * and pay statement it was ever part of. It can be restored from the bottom of
 * the list it came from.
 *
 * It asks first, in words. When it cannot be done (somebody still on a load
 * that is going), it says why and which loads, instead of doing nothing.
 */
export function ArchiveButton({
  kind,
  id,
  name,
  back,
}: {
  kind: Archivable;
  id: string;
  name: string;
  back: Route;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  function archive() {
    startTransition(async () => {
      const result = await archiveRecord({ kind, id });
      if (result.ok) {
        router.push(back);
        return;
      }
      setAsking(false);
      setRefused(result.error);
    });
  }

  if (refused !== null) {
    return (
      <>
        <Notice tone="warning" label="Not archived">
          {refused}
        </Notice>
        <Button onClick={() => setRefused(null)}>OK</Button>
      </>
    );
  }

  if (!asking) {
    return (
      <Button disabled={!ready} onClick={() => setAsking(true)}>
        Archive
      </Button>
    );
  }

  return (
    <>
      <Button onClick={() => setAsking(false)}>Keep {name}</Button>
      <Button disabled={pending} onClick={archive}>
        {pending ? 'Archiving' : 'Archive, keeping the history'}
      </Button>
    </>
  );
}
