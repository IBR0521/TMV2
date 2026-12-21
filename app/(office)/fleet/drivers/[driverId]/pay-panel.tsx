'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  ListRow,
  Notice,
  Select,
  SplitRow,
  StatusChip,
} from '@/ui';
import { payBasisLabel, type PayBasis } from '@/domain/pay';
import { useHydrated } from '@/client/use-hydrated';
import {
  addDeduction,
  endDeduction,
  recordAdvance,
  setPayProfile,
  voidAdvance,
} from '@/server/actions/settlements';
import type { DriverPay } from '@/server/services/settlements';
import { dayWords } from '@/domain/time';

/**
 * How this driver is paid (docs/spec/screens.md, row 13).
 *
 * A new deal never edits the old one: a load is paid by the profile in force
 * on the day it was delivered, so rewriting today's rate would rewrite last
 * week's pay with it. Saving a new one closes the one before it the day
 * before, and the history stays readable.
 */
export function PayPanel({
  driverId,
  pay,
  today,
  canEdit,
}: {
  driverId: string;
  pay: DriverPay;
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const current = pay.profiles.find((profile) => profile.current) ?? null;

  const [basis, setBasis] = useState<PayBasis>(current?.basis ?? 'per_mile');
  const [rate, setRate] = useState(
    current === null || current.basis === 'percent' ? '' : (current.rateCents / 100).toFixed(2),
  );
  const [percent, setPercent] = useState(
    current === null || current.basis !== 'percent' ? '' : String(current.percentBp / 100),
  );
  const [minimum, setMinimum] = useState(
    current?.minimumCents == null ? '' : (current.minimumCents / 100).toFixed(2),
  );
  const [from, setFrom] = useState(today);

  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  function run(work: () => Promise<void>) {
    setProblem(null);
    setSaid(null);
    startTransition(async () => {
      await work();
      router.refresh();
    });
  }

  const rateWords = (profile: DriverPay['profiles'][number]): string => {
    if (profile.basis === 'percent') return `${profile.percentBp / 100}% of the load`;
    if (profile.basis === 'per_mile') return `$${(profile.rateCents / 100).toFixed(2)} a mile`;
    if (profile.basis === 'hourly') return `$${(profile.rateCents / 100).toFixed(2)} an hour`;
    return `$${(profile.rateCents / 100).toFixed(2)} a load`;
  };

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not saved">
          {problem}
        </Notice>
      )}
      {said === null ? null : <Notice label="Saved">{said}</Notice>}

      {pay.profiles.length === 0 ? (
        <ListRow
          label="Not set up"
          title="This driver has no pay deal yet, so their loads pay nothing"
        />
      ) : (
        pay.profiles.map((profile) => (
          <SplitRow
            key={profile.id}
            title={`${payBasisLabel(profile.basis)} · ${rateWords(profile)}`}
            subtitle={
              profile.effectiveTo === null
                ? `From ${profile.effectiveFrom}`
                : `${profile.effectiveFrom} to ${profile.effectiveTo}`
            }
            value={
              profile.minimumCents === null ? (
                '—'
              ) : (
                <>
                  <Amount cents={profile.minimumCents} /> floor
                </>
              )
            }
            valueSub={profile.current ? <StatusChip tone="idle">In force</StatusChip> : undefined}
          />
        ))
      )}

      {!canEdit ? null : (
        <>
          <FormGrid columns={3}>
            <Field label="Paid by">
              <Select
                value={basis}
                aria-label="Paid by"
                onChange={(event) => setBasis(event.target.value as PayBasis)}
              >
                <option value="per_mile">Per mile</option>
                <option value="percent">Percentage of the load</option>
                <option value="flat">Flat per load</option>
                <option value="hourly">Hourly</option>
              </Select>
            </Field>

            {basis === 'percent' ? (
              <Field label="Percentage" hint="28 means 28%.">
                <Input
                  value={percent}
                  inputMode="decimal"
                  aria-label="Percentage"
                  placeholder="e.g. 28"
                  onChange={(event) => setPercent(event.target.value)}
                />
              </Field>
            ) : (
              <Field
                label="Rate"
                hint={
                  basis === 'per_mile'
                    ? 'Dollars a mile, loaded and empty.'
                    : basis === 'hourly'
                      ? 'Dollars an hour.'
                      : 'Dollars a load.'
                }
              >
                <Input
                  value={rate}
                  inputMode="decimal"
                  aria-label="Rate"
                  placeholder="e.g. 0.62"
                  onChange={(event) => setRate(event.target.value)}
                />
              </Field>
            )}

            <Field label="Minimum a week" hint="Optional. Topped up if the week is thin.">
              <Input
                value={minimum}
                inputMode="decimal"
                aria-label="Minimum a week"
                placeholder="0.00"
                onChange={(event) => setMinimum(event.target.value)}
              />
            </Field>

            <Field label="From" hint="Loads delivered before this keep the old rate.">
              <Input
                value={from}
                aria-label="From"
                type="date"
                placeholder={today}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>
          </FormGrid>

          <FormActions>
            <Button
              disabled={pending || !ready}
              onClick={() =>
                run(async () => {
                  const result = await setPayProfile({
                    driverId,
                    basis,
                    rate,
                    percent,
                    minimum,
                    effectiveFrom: from,
                    notes: '',
                  });

                  if (!result.ok) {
                    setProblem(result.error);
                    return;
                  }

                  setSaid('From that day on, this is how they are paid.');
                })
              }
            >
              {pay.profiles.length === 0 ? 'Set the pay' : 'Change the pay'}
            </Button>
          </FormActions>
        </>
      )}
    </>
  );
}

/** What comes off every week, and the money handed over before it. */
export function DeductionsPanel({
  driverId,
  pay,
  today,
  canEdit,
}: {
  driverId: string;
  pay: DriverPay;
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [kind, setKind] = useState<'insurance' | 'lease' | 'escrow' | 'other'>('insurance');
  const [what, setWhat] = useState('');
  const [howMuch, setHowMuch] = useState('');
  const [frequency, setFrequency] = useState<'weekly' | 'monthly'>('weekly');
  const [problem, setProblem] = useState<string | null>(null);

  const running = pay.deductions.filter(
    (deduction) => deduction.endsOn === null || deduction.endsOn >= today,
  );

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not saved">
          {problem}
        </Notice>
      )}

      {running.length === 0 ? (
        <ListRow label="Nothing" title="Nothing comes off this driver's pay" />
      ) : (
        running.map((deduction) => (
          <SplitRow
            key={deduction.id}
            title={deduction.description}
            subtitle={deduction.frequency === 'weekly' ? 'Every week' : 'Once a month'}
            value={<Amount cents={deduction.amountCents} />}
            valueSub={
              !canEdit ? undefined : (
                <Button
                  size="sm"
                  disabled={pending || !ready}
                  onClick={() =>
                    startTransition(async () => {
                      await endDeduction({ driverId, deductionId: deduction.id, on: today });
                      router.refresh();
                    })
                  }
                >
                  Stop it
                </Button>
              )
            }
          />
        ))
      )}

      {!canEdit ? null : (
        <>
          <FormGrid columns={2}>
            <Field label="What for">
              <Select
                value={kind}
                aria-label="What for"
                onChange={(event) =>
                  setKind(event.target.value as 'insurance' | 'lease' | 'escrow' | 'other')
                }
              >
                <option value="insurance">Insurance</option>
                <option value="lease">Lease</option>
                <option value="escrow">Escrow</option>
                <option value="other">Something else</option>
              </Select>
            </Field>

            <Field label="How it reads on the statement">
              <Input
                value={what}
                aria-label="How it reads on the statement"
                placeholder="e.g. Occupational accident"
                onChange={(event) => setWhat(event.target.value)}
              />
            </Field>

            <Field label="Amount" hint="Dollars.">
              <Input
                value={howMuch}
                inputMode="decimal"
                aria-label="Amount"
                placeholder="0.00"
                onChange={(event) => setHowMuch(event.target.value)}
              />
            </Field>

            <Field label="How often" hint="A monthly one comes off the week with the 1st in it.">
              <Select
                value={frequency}
                aria-label="How often"
                onChange={(event) => setFrequency(event.target.value as 'weekly' | 'monthly')}
              >
                <option value="weekly">Every week</option>
                <option value="monthly">Once a month</option>
              </Select>
            </Field>
          </FormGrid>

          <FormActions>
            <Button
              disabled={pending || !ready}
              onClick={() =>
                startTransition(async () => {
                  const result = await addDeduction({
                    driverId,
                    kind,
                    description: what,
                    amount: howMuch,
                    frequency,
                  });

                  if (!result.ok) {
                    setProblem(result.error);
                    return;
                  }

                  setWhat('');
                  setHowMuch('');
                  router.refresh();
                })
              }
            >
              Add the deduction
            </Button>
          </FormActions>
        </>
      )}
    </>
  );
}

/** Money handed over before the week closed. */
export function AdvancesPanel({
  driverId,
  pay,
  today,
  canEdit,
}: {
  driverId: string;
  pay: DriverPay;
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not saved">
          {problem}
        </Notice>
      )}

      {pay.advances.length === 0 ? (
        <ListRow label="None" title="Nothing has been advanced to this driver" />
      ) : (
        pay.advances.map((advance) => (
          <SplitRow
            key={advance.id}
            title={advance.note ?? 'Advance'}
            subtitle={
              advance.voided
                ? `${dayWords(advance.paidOn)} · voided`
                : advance.settlementNumber === null
                  ? `${dayWords(advance.paidOn)} · comes off the next settlement`
                  : `${dayWords(advance.paidOn)} · taken off ${advance.settlementNumber}`
            }
            value={<Amount cents={advance.amountCents} />}
            valueSub={
              !canEdit || advance.voided || advance.settlementNumber !== null ? undefined : (
                <Button
                  size="sm"
                  disabled={pending || !ready}
                  onClick={() =>
                    startTransition(async () => {
                      await voidAdvance({
                        driverId,
                        advanceId: advance.id,
                        reason: 'Recorded by mistake',
                      });
                      router.refresh();
                    })
                  }
                >
                  Void it
                </Button>
              )
            }
          />
        ))
      )}

      {!canEdit ? null : (
        <>
          <FormGrid columns={3}>
            <Field label="Paid on">
              <Input
                value={paidOn}
                aria-label="Paid on"
                placeholder={today}
                onChange={(event) => setPaidOn(event.target.value)}
              />
            </Field>

            <Field label="Amount" hint="Dollars.">
              <Input
                value={amount}
                inputMode="decimal"
                aria-label="Advance amount"
                placeholder="0.00"
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>

            <Field label="What for">
              <Input
                value={note}
                aria-label="What the advance was for"
                placeholder="e.g. Fuel, asked for on the road"
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
          </FormGrid>

          <FormActions>
            <Button
              disabled={pending || !ready}
              onClick={() =>
                startTransition(async () => {
                  const result = await recordAdvance({ driverId, paidOn, amount, note });

                  if (!result.ok) {
                    setProblem(result.error);
                    return;
                  }

                  setAmount('');
                  setNote('');
                  router.refresh();
                })
              }
            >
              Record the advance
            </Button>
          </FormActions>
        </>
      )}
    </>
  );
}
