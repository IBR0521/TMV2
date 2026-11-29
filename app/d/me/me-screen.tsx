'use client';

import { useState, useTransition } from 'react';
import {
  Button,
  ChecklistRow,
  DriverCaption,
  DriverCard,
  DriverKeyValue,
  DriverScreen,
  Field,
  Input,
  Notice,
  Select,
} from '@/ui';
import { COMPLIANCE_KINDS, complianceKindLabel, type ComplianceKind } from '@/domain/fleet';
import type { DriverLoad } from '@/domain/driver';
import { photoFrom } from '@/driver/camera';
import { useDriver } from '@/driver/use-driver';
import { useHydrated } from '@/client/use-hydrated';
import type { MyDocument } from '@/server/services/driver';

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
}: {
  name: string;
  email: string;
  company: string;
  paperwork: MyDocument[];
  loads: DriverLoad[];
  companyId: string;
}) {
  const driver = useDriver(loads, companyId);
  const ready = useHydrated();
  const [busy, startTransition] = useTransition();
  const [kind, setKind] = useState<ComplianceKind>(RENEWABLE[0] ?? 'cdl');
  const [problem, setProblem] = useState<string | null>(null);

  const renewal = driver.capture?.subject === 'me' ? driver.capture : null;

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
              accept="image/*"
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
