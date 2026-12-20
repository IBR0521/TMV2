'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { pdfFromJpegs, type Page } from '@/domain/pdf';
import { accepts, MOST_BYTES } from '@/domain/uploads';
import { sendMyPaper } from '@/server/actions/driver-web';
import { photoFrom } from '@/driver/camera';
import { uploadPath, uploadPdf } from '@/driver/upload';

/**
 * Sending a paper from the website: a BOL, a POD, a receipt, or a renewed
 * licence.
 *
 * It ends exactly where a photograph from the phone app ends: one PDF in the
 * carrier's folder and a fact saying what it is, which the worker files. One
 * PDF goes as it is; photographs are joined into one PDF, a page each, by the
 * app's own code. HEIC is left off the list because a browser outside Safari
 * cannot open one to make the page.
 */
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

type Target =
  | { subject: 'load'; loadId: string; stopId: string | null }
  | { subject: 'me' };

export function SendPaper<K extends string>({
  target,
  kinds,
  first,
  companyId,
}: {
  target: Target;
  kinds: ReadonlyArray<{ value: K; label: string }>;
  first: K;
  companyId: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<K>(first);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  // A new input each time, so the same file can be picked again after a send.
  const [picker, setPicker] = useState(0);

  async function asPdf(): Promise<{ bytes: Uint8Array; pages: number } | string> {
    const pdfs = files.filter((file) => file.type === 'application/pdf');
    if (pdfs.length > 0) {
      if (files.length > 1) return 'Send one PDF on its own, or photos together.';
      const bytes = new Uint8Array(await files[0]!.arrayBuffer());
      return { bytes, pages: 1 };
    }

    const pages: Page[] = [];
    for (const file of files) {
      const page = await photoFrom(file);
      if (page === null) return `${file.name} could not be opened as a photo.`;
      pages.push(page);
    }

    const bytes = pdfFromJpegs(pages);
    if (bytes === null) return 'Those photos could not be put together.';
    return { bytes, pages: pages.length };
  }

  function send() {
    startTransition(async () => {
      setProblem(null);
      setSent(null);

      if (files.length === 0) {
        setProblem('Choose the file first.');
        return;
      }

      const made = await asPdf();
      if (typeof made === 'string') {
        setProblem(made);
        return;
      }
      if (made.bytes.byteLength > MOST_BYTES) {
        setProblem('That comes to more than 25 MB. Send fewer pages at a time.');
        return;
      }

      const id = crypto.randomUUID();
      if (!(await uploadPdf(uploadPath(companyId, id), made.bytes))) {
        setProblem('The upload did not go through. Check the connection and send it again.');
        return;
      }

      const result = await sendMyPaper(
        target.subject === 'load'
          ? { id, sizeBytes: made.bytes.byteLength, pages: made.pages, subject: 'load', loadId: target.loadId, stopId: target.stopId, kind: kind as never }
          : { id, sizeBytes: made.bytes.byteLength, pages: made.pages, subject: 'me', kind: kind as never },
      );

      if (!result.ok) {
        setProblem(result.error);
        return;
      }

      const label = kinds.find((option) => option.value === kind)?.label ?? 'Paper';
      setSent(`${label} sent. The office will have it in a moment.`);
      setFiles([]);
      setPicker((count) => count + 1);
      router.refresh();
    });
  }

  return (
    <>
      <FormGrid columns={2}>
        <Field label="What it is">
          <Select
            aria-label="What it is"
            value={kind}
            onChange={(event) => setKind(event.target.value as K)}
          >
            {kinds.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="File"
          hint={
            files.length === 0
              ? 'A PDF, or photos of each page. Up to 25 MB.'
              : files.length === 1
                ? files[0]!.name
                : `${files.length} photos, one page each`
          }
        >
          <Input
            key={picker}
            type="file"
            multiple
            accept={accepts(TYPES)}
            aria-label="File"
            onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
          />
        </Field>
      </FormGrid>

      {problem === null ? null : (
        <Notice tone="warning" label="Not sent">
          {problem}
        </Notice>
      )}
      {sent === null ? null : <Notice label="Sent">{sent}</Notice>}

      <FormActions>
        <Button disabled={pending || !ready || files.length === 0} onClick={send}>
          {pending ? 'Sending' : 'Send'}
        </Button>
      </FormActions>
    </>
  );
}
