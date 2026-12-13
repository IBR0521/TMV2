'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { browserDb } from '@/server/db/browser';
import { requestRateConUpload, startRateCon } from '@/server/actions/rate-con';
import { accepts } from '@/domain/uploads';

/**
 * Drop a rate con here (docs/spec/screens.md, row 3).
 *
 * The browser asks the server where to put the file, uploads it there, and then
 * asks for the document row — so it never chooses its own path, and the storage
 * policy checks the company folder again anyway. Making the row is what starts
 * the reading: a trigger writes the event and queues the worker's job in the
 * same transaction, so by the time this screen moves on, the work has begun.
 */
const READABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

type Readable = (typeof READABLE)[number];

function asReadable(mime: string): Readable | null {
  return (READABLE as readonly string[]).includes(mime) ? (mime as Readable) : null;
}

export function RateConDrop() {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  function send() {
    if (file === null) return;
    setError(null);

    startTransition(async () => {
      const mime = asReadable(file.type);
      if (mime === null) {
        setError('A rate con has to be a PDF or a JPEG, PNG or WebP photo.');
        return;
      }

      const target = await requestRateConUpload({ mime });
      if (!target.ok) {
        setError(target.error);
        return;
      }

      const sent = await browserDb()
        .storage.from('documents')
        .upload(target.data.path, file, { contentType: file.type });

      if (sent.error) {
        setError('That file could not be uploaded. Try again.');
        return;
      }

      const started = await startRateCon({
        path: target.data.path,
        mime,
        sizeBytes: file.size,
      });

      if (!started.ok) {
        setError(started.error);
        return;
      }

      router.push(`/loads/new?document=${started.data.documentId}`);
    });
  }

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not read">
          {error}
        </Notice>
      )}

      <FormGrid columns={1}>
        <Field
          label="Rate confirmation"
          hint={
            file === null
              ? 'PDF or a photo. What it says is checked by you before anything is saved.'
              : file.name
          }
        >
          <Input
            type="file"
            accept={accepts()}
            aria-label="Rate confirmation"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        {/* Secondary: the primary button on this screen belongs to the load
            being created, which is the form below (CLAUDE.md rule 7). */}
        <Button disabled={pending || !ready || file === null} onClick={send}>
          {pending ? 'Uploading' : 'Read it'}
        </Button>
      </FormActions>
    </>
  );
}
