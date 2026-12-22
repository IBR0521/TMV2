'use client';

import { useState, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Button,
  ChecklistRow,
  DriverCaption,
  DriverCard,
  DriverScreen,
  Field,
  Input,
  Notice,
  Select,
} from '@/ui';
import { nextStop, paperworkLoads, type DriverLoad } from '@/domain/driver';
import { PHOTO_KINDS, photoKindLabel, type PhotoKind } from '@/domain/photo';
import { photoFrom } from '@/driver/camera';
import { useDriver } from '@/driver/use-driver';
import { useHydrated } from '@/client/use-hydrated';
import { accepts, PHOTO_TYPES } from '@/domain/uploads';

/**
 * D3, Capture: photograph the paperwork and send it.
 *
 * Everything happens on the phone first. Each page is resized, kept in
 * IndexedDB as it is taken, and the document only goes anywhere when the
 * driver says it is finished — half a bill of lading is worse than none,
 * because it looks like a whole one. With no signal the pages simply wait,
 * and a driver can close the app and come back to them.
 *
 * The form controls are the office kit's, because the driver kit has none of
 * its own and inventing some inside a page is exactly what CLAUDE.md rule 7
 * forbids.
 */
export function CaptureScreen({
  initial,
  companyId,
}: {
  initial: DriverLoad[];
  companyId: string;
}) {
  const driver = useDriver(initial, companyId);
  const ready = useHydrated();
  const [busy, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  // The load being run, then the ones just delivered, which stay on the phone
  // for their paperwork (src/domain/driver.ts). "Send paperwork" on a
  // delivered load opens this screen with ?load= naming it.
  const choices = paperworkLoads(driver.loads, new Date());
  const asked = useSearchParams().get('load');
  const [chosen, setChosen] = useState<string | null>(asked);
  // Pages already taken belong to the load they were taken for.
  const draftFor = driver.capture?.subject === 'load' ? driver.capture.loadId : null;
  const load =
    choices.find((one) => one.id === (draftFor ?? chosen)) ?? choices[0] ?? null;
  const stop = load === null || load.status === 'delivered' ? null : nextStop(load);

  // At a delivery, or after it, the thing in a driver's hand is the POD;
  // everywhere else it is the bill of lading. They can change it.
  const [kind, setKind] = useState<PhotoKind>(
    load?.status === 'delivered' || stop?.type === 'delivery' ? 'pod' : 'bol',
  );

  function choose(id: string) {
    setChosen(id);
    const next = choices.find((one) => one.id === id);
    if (next?.status === 'delivered') setKind('pod');
  }

  function take(file: File | null) {
    if (file === null || load === null) return;
    setProblem(null);

    startTransition(async () => {
      const page = await photoFrom(file);
      if (page === null) {
        setProblem('That photo could not be used. Take it again.');
        return;
      }

      if (driver.capture === null) {
        await driver.startCapture(kind, 'load', load.id, stop?.id ?? null);
      }
      await driver.addPage(page);
    });
  }

  if (load === null) {
    return (
      <DriverScreen title="Paperwork" sync={driver.sync} tab="capture">
        <DriverCard label="Nothing to send">
          <div className="font-medium">No load to put paperwork on</div>
          <DriverCaption>
            Photographs are filed against the load you are running, or one you delivered in the last
            few days. When dispatch puts you on one, send its paperwork from here.
          </DriverCaption>
        </DriverCard>
      </DriverScreen>
    );
  }

  const pages = driver.capture?.pages ?? [];
  // A draft started on the Me screen is the driver's own paperwork; this
  // screen only ever shows freight paperwork.
  const sending = (driver.capture?.subject === 'load' ? driver.capture.kind : kind) as PhotoKind;

  return (
    <DriverScreen
      title="Paperwork"
      sync={driver.sync}
      tab="capture"
      /**
       * Pinned above the tabs rather than sitting under the pages. Four
       * photographs used to push Send off the bottom of the screen, which is
       * a poor place for the only thing this screen is for.
       */
      actions={
        pages.length === 0 ? undefined : (
          <>
            <Button
              variant="primary"
              size="xl"
              disabled={busy || !ready || driver.working}
              onClick={() => void driver.sendCapture()}
            >
              {driver.working
                ? 'Sending'
                : `Send ${pages.length === 1 ? 'it' : `${pages.length} pages`}`}
            </Button>

            <Button size="field" disabled={busy || !ready} onClick={() => void driver.discardCapture()}>
              Start again
            </Button>
          </>
        )
      }
    >
      <DriverCaption>
        {photoKindLabel(sending)} · Load #{load.loadNumber}
      </DriverCaption>

      {driver.canStore ? null : (
        <Notice tone="warning" label="Not saved">
          This browser will not keep photographs on the phone, so they have to be sent while you
          have signal.
        </Notice>
      )}

      {problem === null ? null : (
        <Notice tone="warning" label="Not added">
          {problem}
        </Notice>
      )}

      <DriverCard label="What you are sending">
        {choices.length > 1 && driver.capture === null ? (
          <div className="mb-3.5">
            <Field label="Load">
              <Select value={load.id} aria-label="Load" onChange={(event) => choose(event.target.value)}>
                {choices.map((one) => (
                  <option key={one.id} value={one.id}>
                    {`Load #${one.loadNumber}${one.status === 'delivered' ? ' · delivered' : ''}`}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        {driver.capture !== null ? (
          <DriverCaption>
            Adding pages to a {photoKindLabel(sending).toLowerCase()}. Send it, or start again, to
            photograph something else.
          </DriverCaption>
        ) : (
          <Field label="Document">
            <Select
              value={kind}
              aria-label="Document"
              onChange={(event) => setKind(event.target.value as PhotoKind)}
            >
              {PHOTO_KINDS.map((option) => (
                <option key={option} value={option}>
                  {photoKindLabel(option)}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div className="mt-3.5">
          <Field
            label={pages.length === 0 ? 'Photograph it' : 'Add another page'}
            hint="One photo per page. They are joined into one document."
          >
            <Input
              type="file"
              accept={accepts(PHOTO_TYPES)}
              capture="environment"
              // The control says what it does now, not what it did when the
              // screen was empty: a label that goes stale is one a screen
              // reader reads wrongly.
              aria-label={pages.length === 0 ? 'Photograph it' : 'Add another page'}
              disabled={busy || !ready}
              onChange={(event) => take(event.target.files?.[0] ?? null)}
            />
          </Field>
        </div>
      </DriverCard>

      <DriverCard label="Pages" padded={false}>
        {pages.length === 0 ? (
          <ChecklistRow label="No pages yet" status="Photograph the first one" />
        ) : (
          pages.map((page, index) => (
            <ChecklistRow
              key={index}
              label={`Page ${index + 1}`}
              status={`${page.size.width} × ${page.size.height}`}
              action={
                <Button
                  size="sm"
                  disabled={busy || !ready}
                  onClick={() => void driver.removePage(index)}
                >
                  Remove
                </Button>
              }
            />
          ))
        )}
      </DriverCard>

    </DriverScreen>
  );
}
