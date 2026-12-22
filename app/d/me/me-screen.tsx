'use client';

import { useCallback, useEffect, useState, useSyncExternalStore, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  ChecklistRow,
  DriverCaption,
  DriverCard,
  DriverKeyValue,
  DriverScreen,
  Field,
  InsetNote,
  Input,
  Notice,
  Select,
} from '@/ui';
import { COMPLIANCE_KINDS, complianceKindLabel, type ComplianceKind } from '@/domain/fleet';
import type { DriverLoad } from '@/domain/driver';
import { alertState, standalone, turnOffAlerts, turnOnAlerts, type AlertState } from '@/driver/alerts';
import { photoFrom } from '@/driver/camera';
import { stopTracking } from '@/driver/position';
import { signOut } from '@/server/actions/session';
import { useInstallOffer } from '@/driver/install';
import { useDriver } from '@/driver/use-driver';
import { useHydrated } from '@/client/use-hydrated';
import type { MyDocument } from '@/server/services/driver';
import { accepts, PHOTO_TYPES } from '@/domain/uploads';

/**
 * D5, Me: who you are, what keeps you legal, and a camera for a renewal.
 *
 * The paperwork is read-only here, deliberately. A driver photographs a new
 * licence and the office puts the date on it — a driver who could type their
 * own expiry date could keep themselves legal on paper for ever, which is the
 * one thing the compliance rule exists to prevent.
 *
 * Notification and Home Screen setup are the other half of this screen in the
 * spec; they are phase 4c, where the push key lives.
 */
const RENEWABLE: readonly ComplianceKind[] = COMPLIANCE_KINDS.filter(
  (kind) => kind === 'cdl' || kind === 'medical',
);

export function MeScreen({
  name,
  email,
  company,
  paperwork,
  loads,
  companyId,
  driverId,
}: {
  name: string;
  email: string;
  company: string;
  paperwork: MyDocument[];
  loads: DriverLoad[];
  companyId: string;
  driverId: string;
}) {
  const driver = useDriver(loads, companyId);
  const router = useRouter();
  const ready = useHydrated();
  const [busy, startTransition] = useTransition();
  const [kind, setKind] = useState<ComplianceKind>(RENEWABLE[0] ?? 'cdl');
  const [problem, setProblem] = useState<string | null>(null);

  const { offer } = useInstallOffer();
  const [alerts, setAlerts] = useState<AlertState | null>(null);
  const [alertProblem, setAlertProblem] = useState<string | null>(null);

  // Read after the page is live, like the storage check: the server cannot
  // know how this app was opened, and a card telling somebody to install an
  // app they already installed is worse than no card.
  const installed = useSyncExternalStore(
    () => () => {},
    standalone,
    () => true,
  );

  const renewal = driver.capture?.subject === 'me' ? driver.capture : null;

  const askTheBrowser = useCallback(() => {
    void alertState().then(setAlerts);
  }, []);

  useEffect(askTheBrowser, [askTheBrowser]);

  function turnOn() {
    setAlertProblem(null);
    startTransition(async () => {
      const result = await turnOnAlerts(companyId, driverId);
      if (!result.ok) setAlertProblem(result.because);
      askTheBrowser();
    });
  }

  function turnOff() {
    setAlertProblem(null);
    startTransition(async () => {
      await turnOffAlerts();
      askTheBrowser();
    });
  }

  function take(file: File | null) {
    if (file === null) return;
    setProblem(null);

    startTransition(async () => {
      const page = await photoFrom(file);
      if (page === null) {
        setProblem('That photo could not be used. Take it again.');
        return;
      }

      if (renewal === null) await driver.startCapture(kind, 'me', null, null);
      await driver.addPage(page);
    });
  }

  return (
    <DriverScreen title="Me" sync={driver.sync} tab="me">
      <DriverCard label="You">
        <div className="font-medium">{name}</div>
        <DriverCaption>{email}</DriverCaption>
        <DriverKeyValue first label="Driving for" value={company} />

        {/* A driver handing the phone back, or one who signed in on
            somebody else's, needs a way out. The office has one in
            Settings; this is the same action. */}
        <div className="mt-3.5">
          <Button
            size="field"
            disabled={busy || !ready}
            onClick={() =>
              startTransition(async () => {
                await stopTracking();
                await signOut({});
                router.replace('/login?next=%2Fd');
                router.refresh();
              })
            }
          >
            Sign out
          </Button>
        </div>
      </DriverCard>

      <DriverCard label="Your paperwork" padded={false}>
        {paperwork.length === 0 ? (
          <ChecklistRow label="Nothing on file" status="The office keeps these" />
        ) : (
          paperwork.map((document) => (
            <ChecklistRow
              key={document.id}
              label={document.label}
              status={document.expiry?.label ?? 'No expiry date'}
            />
          ))
        )}
      </DriverCard>

      {paperwork.some((document) => document.expiry?.state === 'expired') ? (
        <Notice tone="warning" label="Out of date">
          Something on file has run out. Photograph the renewal here as soon as you have it.
        </Notice>
      ) : null}

      {problem === null ? null : (
        <Notice tone="warning" label="Not added">
          {problem}
        </Notice>
      )}

      {installed ? null : (
        <DriverCard label="Put it on your Home Screen">
          <div className="font-medium">Keep TruckMates on your Home Screen</div>
          <DriverCaption>
            It opens without signal that way, and on an iPhone it is the only way alerts can
            reach you at all.
          </DriverCaption>
          {offer === null ? (
            <>
              <DriverKeyValue first label="On an iPhone" value="Share, then Add to Home Screen" />
              <DriverKeyValue label="On Android" value="Menu, then Install app" />
            </>
          ) : (
            <Button size="field" className="mt-3.5" disabled={!ready} onClick={offer}>
              Install it
            </Button>
          )}
        </DriverCard>
      )}

      <DriverCard label="Alerts">
        <div className="font-medium">
          {alerts === 'on' ? 'Alerts are on' : 'A new load, a new time, a photo to take again'}
        </div>

        <DriverCaption>
          {alerts === 'on'
            ? 'This phone will buzz for a new load, a changed appointment and a photograph the office cannot use.'
            : 'Turn them on and you will not have to keep opening the app to find out.'}
        </DriverCaption>

        {alertProblem === null ? null : <InsetNote>{alertProblem}</InsetNote>}

        {alerts === 'refused' ? (
          <InsetNote>
            This phone is set to refuse notifications from TruckMates. Turn them back on in its
            settings, then come back here.
          </InsetNote>
        ) : null}

        {alerts === 'needs_install' ? (
          <InsetNote>Add it to your Home Screen first; an iPhone allows alerts only then.</InsetNote>
        ) : null}

        {alerts === 'unsupported' ? (
          <InsetNote>This phone cannot do alerts. Everything else still works.</InsetNote>
        ) : null}

        {alerts === 'off' ? (
          <Button size="field" className="mt-3.5" disabled={busy || !ready} onClick={turnOn}>
            Turn alerts on
          </Button>
        ) : null}

        {alerts === 'on' ? (
          <Button size="field" className="mt-3.5" disabled={busy || !ready} onClick={turnOff}>
            Turn them off
          </Button>
        ) : null}
      </DriverCard>

      <DriverCard label="Send a renewal">
        {renewal === null ? (
          <Field label="What is it">
            <Select
              value={kind}
              aria-label="What is it"
              onChange={(event) => setKind(event.target.value as ComplianceKind)}
            >
              {RENEWABLE.map((option) => (
                <option key={option} value={option}>
                  {complianceKindLabel(option)}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <DriverCaption>
            {complianceKindLabel(renewal.kind as ComplianceKind)} · {renewal.pages.length}{' '}
            {renewal.pages.length === 1 ? 'page' : 'pages'}
          </DriverCaption>
        )}

        <div className="mt-3.5">
          <Field label="Photograph it" hint="Both sides if there are two.">
            <Input
              type="file"
              accept={accepts(PHOTO_TYPES)}
              capture="environment"
              aria-label="Photograph it"
              disabled={busy || !ready}
              onChange={(event) => take(event.target.files?.[0] ?? null)}
            />
          </Field>
        </div>

        <DriverCaption>
          The office puts the new date on it. Yours stays as it is until they do.
        </DriverCaption>
      </DriverCard>

      {renewal === null || renewal.pages.length === 0 ? null : (
        <>
          <Button
            variant="primary"
            size="xl"
            disabled={busy || !ready || driver.working}
            onClick={() => void driver.sendCapture()}
          >
            {driver.working ? 'Sending' : 'Send it'}
          </Button>

          <Button size="field" disabled={busy || !ready} onClick={() => void driver.discardCapture()}>
            Start again
          </Button>
        </>
      )}
    </DriverScreen>
  );
}
