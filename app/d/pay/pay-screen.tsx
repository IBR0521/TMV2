'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  Button,
  DriverCaption,
  DriverCard,
  DriverKeyValue,
  DriverScreen,
  InsetNote,
  Notice,
  StatusChip,
  Textarea,
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { openMyStatement, questionMyPay } from '@/server/actions/driver-pay';
import type { DriverSettlement } from '@/server/services/driver-pay';

/**
 * My pay, D4.
 *
 * The newest week is open; the rest are a tap away. Every line is there with
 * its figure, because the point of a statement is that a driver can add it up
 * themselves — and beside each one, a way to ask about it that does not mean
 * finding somebody on the phone at eleven at night.
 */
export function PayScreen({ settlements }: { settlements: DriverSettlement[] }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [open, setOpen] = useState<string | null>(settlements[0]?.id ?? null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  function openStatement(settlementId: string) {
    // The tab is opened before the await: a phone browser blocks a window
    // opened after one, and the driver gets nothing.
    const tab = window.open('', '_blank');

    startTransition(async () => {
      const result = await openMyStatement({ settlementId });

      if (!result.ok) {
        tab?.close();
        setProblem(result.error);
        return;
      }

      if (tab === null) window.location.href = result.data.url;
      else tab.location.href = result.data.url;
    });
  }

  function ask(lineId: string) {
    setProblem(null);
    setSaid(null);

    startTransition(async () => {
      const result = await questionMyPay({ lineId, note });

      if (!result.ok) {
        setProblem(result.error);
        return;
      }

      setAsking(null);
      setNote('');
      setSaid('The office has it. They will come back to you.');
      router.refresh();
    });
  }

  if (settlements.length === 0) {
    return (
      <DriverScreen title="My pay" tab="pay">
        <DriverCard label="Nothing yet">
          <div className="font-medium">No pay statements yet</div>
          <DriverCaption>
            When the office approves a week, the statement appears here with every load on it.
          </DriverCaption>
        </DriverCard>
      </DriverScreen>
    );
  }

  return (
    <DriverScreen title="My pay" tab="pay">
      {problem === null ? null : (
        <Notice tone="warning" label="Not done">
          {problem}
        </Notice>
      )}
      {said === null ? null : <Notice label="Sent">{said}</Notice>}

      {settlements.map((settlement) => {
        const showing = open === settlement.id;

        return (
          <DriverCard key={settlement.id} label={`Week of ${settlement.periodLabel}`}>
            <div className="flex justify-between items-start gap-3">
              <div>
                <div className="font-medium">{settlement.periodLabel}</div>
                <DriverCaption>
                  {settlement.settlementNumber}
                  {settlement.carriedOutCents === 0
                    ? ''
                    : ' · some of it carries to next week'}
                </DriverCaption>
              </div>
              <div className="text-right">
                <div className="font-semibold">
                  <Amount cents={settlement.netCents} />
                </div>
                <StatusChip tone={settlement.status === 'paid' ? 'normal' : 'idle'}>
                  {settlement.status === 'paid' ? 'Paid' : 'Approved'}
                </StatusChip>
              </div>
            </div>

            {!showing ? (
              <div className="mt-3.5">
                <Button
                  size="sm"
                  disabled={!ready}
                  onClick={() => {
                    setOpen(settlement.id);
                    setAsking(null);
                  }}
                >
                  See the lines
                </Button>
              </div>
            ) : (
              <>
                {settlement.lines.map((line) => (
                  <div key={line.id}>
                    <DriverKeyValue
                      label={line.description}
                      value={<Amount cents={line.amountCents} />}
                    />

                    {asking !== line.id ? (
                      <div className="mt-1.5">
                        {line.questioned ? (
                          <DriverCaption>You asked about this one.</DriverCaption>
                        ) : (
                          <Button
                            size="sm"
                            disabled={!ready}
                            onClick={() => {
                              setAsking(line.id);
                              setNote('');
                              setSaid(null);
                            }}
                          >
                            Question this
                          </Button>
                        )}
                      </div>
                    ) : (
                      <InsetNote>
                        <Textarea
                          value={note}
                          rows={3}
                          aria-label="What looks wrong"
                          placeholder="What looks wrong?"
                          onChange={(event) => setNote(event.target.value)}
                        />
                        <div className="flex gap-2 mt-2.5">
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={pending || !ready}
                            onClick={() => ask(line.id)}
                          >
                            {pending ? 'Sending' : 'Send it'}
                          </Button>
                          <Button size="sm" disabled={pending} onClick={() => setAsking(null)}>
                            Cancel
                          </Button>
                        </div>
                      </InsetNote>
                    )}
                  </div>
                ))}

                <DriverKeyValue
                  label="Earned"
                  value={<Amount cents={settlement.grossCents} />}
                  first
                />
                <DriverKeyValue
                  label="Taken off"
                  value={<Amount cents={-settlement.deductionsCents} />}
                />
                {settlement.carriedInCents === 0 ? null : (
                  <DriverKeyValue
                    label="Brought forward"
                    value={<Amount cents={settlement.carriedInCents} />}
                  />
                )}
                <DriverKeyValue label="Net pay" value={<Amount cents={settlement.netCents} />} />
                {settlement.carriedOutCents === 0 ? null : (
                  <DriverKeyValue
                    label="Carried to next week"
                    value={<Amount cents={settlement.carriedOutCents} />}
                  />
                )}

                <div className="flex gap-2 mt-4">
                  {!settlement.hasStatement ? null : (
                    <Button
                      size="xl"
                      variant="primary"
                      disabled={pending || !ready}
                      onClick={() => openStatement(settlement.id)}
                    >
                      Open statement
                    </Button>
                  )}
                  <Button size="xl" disabled={!ready} onClick={() => setOpen(null)}>
                    Close
                  </Button>
                </div>
              </>
            )}
          </DriverCard>
        );
      })}
    </DriverScreen>
  );
}
