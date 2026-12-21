'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, EmptyState, ListRow, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { deleteRecord, restoreRecord } from '@/server/actions/archive';
import type { Archivable, ArchivedRow } from '@/server/services/archive';
import { dayWords } from '@/domain/time';

/**
 * What has been archived, with the way back.
 *
 * Restore puts it back on the lists (and lets a driver sign in again). Delete,
 * for the owner, removes it for good — and the database refuses that for
 * anything with history on it, which then simply stays archived. Delete asks
 * once more in words before it does anything.
 */
export function ArchivedList({
  kind,
  rows,
  canDelete,
}: {
  kind: Archivable;
  rows: ArchivedRow[];
  canDelete: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function run(work: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await work();
      setAsking(null);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return <EmptyState title="Nothing archived" hint="What you archive waits here, and can be restored." />;
  }

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not done">
          {error}
        </Notice>
      )}
      {rows.map((row) => (
        <ListRow
          key={row.id}
          label={`Archived ${dayWords(row.archivedOn)}`}
          title={row.name}
          action={
            asking === row.id ? (
              <>
                <Button disabled={pending} onClick={() => setAsking(null)}>
                  Keep it
                </Button>
                <Button
                  disabled={pending || !ready}
                  onClick={() => run(() => deleteRecord({ kind, id: row.id }))}
                >
                  {pending ? 'Deleting' : `Delete ${row.name} for good`}
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  aria-label={`Restore ${row.name}`}
                  disabled={pending || !ready}
                  onClick={() => run(() => restoreRecord({ kind, id: row.id }))}
                >
                  Restore
                </Button>
                {canDelete ? (
                  <Button
                    size="sm"
                    aria-label={`Delete ${row.name}`}
                    disabled={pending || !ready}
                    onClick={() => setAsking(row.id)}
                  >
                    Delete
                  </Button>
                ) : null}
              </>
            )
          }
        />
      ))}
    </>
  );
}
