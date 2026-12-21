'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  EmptyState,
  Field,
  FormActions,
  FormGrid,
  Input,
  ListRow,
  Panel,
  PanelHeader,
  Select,
  StatusChip,
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { browserDb } from '@/server/db/browser';
import { addLoadPaper, openDocument, requestUpload } from '@/server/actions/documents';
import { accepts } from '@/domain/uploads';

/**
 * The paper behind a load: what the driver sent, the rate con it was made
 * from, and a way for the office to add what came some other way — the POD
 * the broker emailed, the BOL out of the driver's folder.
 *
 * This is what the invoice packet is built from, so a draft invoice that says
 * "Missing POD" is answered here.
 */
export type PaperView = {
  id: string;
  label: string;
  title: string;
  fileId: string;
  problem: string | null;
};

type Kind = 'pod' | 'bol' | 'rate_con';

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'pod', label: 'POD' },
  { value: 'bol', label: 'BOL' },
  { value: 'rate_con', label: 'Rate con' },
];

/** What the invoice packet can hold; a HEIC would be filed and then left out. */
const UPLOADABLE = ['image/jpeg', 'image/png', 'application/pdf'] as const;

type Uploadable = (typeof UPLOADABLE)[number];

function asUploadable(mime: string): Uploadable | null {
  return (UPLOADABLE as readonly string[]).includes(mime) ? (mime as Uploadable) : null;
}

export function Paperwork({
  loadId,
  papers,
  missing,
}: {
  loadId: string;
  papers: PaperView[];
  /** What the invoice is waiting on, in words, or null. */
  missing: string | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<Kind>('pod');
  const [file, setFile] = useState<File | null>(null);
  const [picker, setPicker] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function add() {
    if (file === null) {
      setError('Choose the file first.');
      return;
    }
    const chosen = file;
    setError(null);

    startTransition(async () => {
      const mime = asUploadable(chosen.type);
      if (mime === null) {
        setError('Upload a PDF, a JPEG or a PNG.');
        return;
      }

      const target = await requestUpload({ mime, sizeBytes: chosen.size });
      if (!target.ok) {
        setError(target.error);
        return;
      }

      const sent = await browserDb()
        .storage.from('documents')
        .upload(target.data.path, chosen, { contentType: chosen.type });

      if (sent.error) {
        setError('That file could not be uploaded. Try again.');
        return;
      }

      const result = await addLoadPaper({
        path: target.data.path,
        mime,
        sizeBytes: chosen.size,
        loadId,
        kind,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setFile(null);
      // A new key empties the file input, which has no value to reset.
      setPicker((n) => n + 1);
      router.refresh();
    });
  }

  async function open(fileId: string) {
    setError(null);

    // Opened on the click itself: a browser only allows a new tab while it can
    // still see the gesture, and signing the link takes a round trip.
    const tab = window.open('', '_blank');
    if (tab !== null) tab.opener = null;

    const result = await openDocument({ fileId });

    if (!result.ok) {
      tab?.close();
      setError(result.error);
      return;
    }

    if (tab === null) window.location.assign(result.data.url);
    else tab.location.replace(result.data.url);
  }

  return (
    <Panel label="Paperwork">
      <PanelHeader title="Paperwork" count={papers.length} />

      {papers.length === 0 ? (
        <EmptyState
          title="No paperwork on this load"
          hint="The driver's photos land here, or add a POD or BOL that came another way."
        />
      ) : (
        papers.map((paper) => (
          <ListRow
            key={paper.id}
            label={paper.label}
            title={paper.title}
            action={
              <>
                {paper.problem === null ? null : (
                  <StatusChip tone="warning" dot>
                    {paper.problem}
                  </StatusChip>
                )}
                <Button
                  size="sm"
                  aria-label={`View ${paper.label}`}
                  disabled={!ready}
                  onClick={() => void open(paper.fileId)}
                >
                  View
                </Button>
              </>
            }
          />
        ))
      )}

      <FormGrid>
        <Field label="Paper" error={error ?? undefined}>
          <Select
            value={kind}
            aria-label="Paper kind"
            onChange={(event) => setKind(event.target.value as Kind)}
          >
            {KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Scan or photo"
          hint={
            file !== null
              ? file.name
              : missing === null
                ? 'A PDF, JPEG or PNG, up to 25 MB.'
                : `The invoice is waiting on this: ${missing}.`
          }
        >
          <Input
            key={picker}
            type="file"
            accept={accepts(UPLOADABLE)}
            aria-label="Paper file"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button disabled={pending || !ready || file === null} onClick={add}>
          {pending ? 'Adding' : 'Add paper'}
        </Button>
      </FormActions>
    </Panel>
  );
}
