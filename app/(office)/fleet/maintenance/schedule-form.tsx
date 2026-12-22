'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { COMMON_TASKS } from '@/domain/maintenance';
import { archiveSchedule, saveSchedule } from '@/server/actions/maintenance';
import type { Unit } from './work-order-form';

export type Schedule = {
  id: string;
  unitId: string;
  task: string;
  intervalMiles: number | null;
  intervalDays: number | null;
  lastDoneOn: string | null;
  lastDoneOdometer: number | null;
};

/**
 * One service schedule. New and edit are the same form (CLAUDE.md rule 7).
 *
 * Both intervals are offered because a brake check is "every 6 months or
 * 30,000 miles, whichever comes first", and a form that only takes one of
 * those makes the carrier choose which half of their own rule to keep.
 *
 * "Last done" is asked for rather than worked out from the work orders: a
 * carrier setting this up today knows when the oil was last changed, and
 * TruckMates has no record of it.
 */
export function ScheduleForm({
  units,
  existing,
}: {
  units: Unit[];
  existing: Schedule | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [unitId, setUnitId] = useState(existing?.unitId ?? units[0]?.id ?? '');
  const [task, setTask] = useState(existing?.task ?? COMMON_TASKS[0]);
  const [intervalMiles, setIntervalMiles] = useState(
    existing?.intervalMiles === null || existing?.intervalMiles === undefined
      ? ''
      : String(existing.intervalMiles),
  );
  const [intervalDays, setIntervalDays] = useState(
    existing?.intervalDays === null || existing?.intervalDays === undefined
      ? ''
      : String(existing.intervalDays),
  );
  const [lastDoneOn, setLastDoneOn] = useState(existing?.lastDoneOn ?? '');
  const [lastDoneOdometer, setLastDoneOdometer] = useState(
    existing?.lastDoneOdometer === null || existing?.lastDoneOdometer === undefined
      ? ''
      : String(existing.lastDoneOdometer),
  );

  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const unit = units.find((entry) => entry.id === unitId) ?? null;
  const known: readonly string[] = COMMON_TASKS;

  function save() {
    setProblem(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await saveSchedule({
        id: existing?.id,
        unitType: unit?.kind ?? 'truck',
        unitId,
        task,
        intervalMiles,
        intervalDays,
        lastDoneOn,
        lastDoneOdometer,
      });

      if (!result.ok) {
        setProblem(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      router.push('/fleet/maintenance');
      router.refresh();
    });
  }

  function stop() {
    if (existing === null) return;
    setProblem(null);

    startTransition(async () => {
      const result = await archiveSchedule({ scheduleId: existing.id });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      router.push('/fleet/maintenance');
      router.refresh();
    });
  }

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not saved">
          {problem}
        </Notice>
      )}

      <FormGrid columns={2}>
        <Field label="Unit" error={first('unitId')}>
          <Select
            value={unitId}
            aria-label="Unit"
            onChange={(event) => setUnitId(event.target.value)}
          >
            {units.length === 0 ? <option value="">No units yet</option> : null}
            {units.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Service" error={first('task')}>
          <Select value={task} aria-label="Service" onChange={(event) => setTask(event.target.value)}>
            {known.includes(task) ? null : <option value={task}>{task}</option>}
            {COMMON_TASKS.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Every, in miles"
          hint="Leave empty for a service that runs on the calendar."
          error={first('intervalMiles')}
        >
          <Input
            value={intervalMiles}
            inputMode="numeric"
            aria-label="Every, in miles"
            placeholder="e.g. 25000"
            onChange={(event) => setIntervalMiles(event.target.value)}
          />
        </Field>

        <Field
          label="Every, in days"
          hint="Both filled in means whichever comes first."
          error={first('intervalDays')}
        >
          <Input
            value={intervalDays}
            inputMode="numeric"
            aria-label="Every, in days"
            placeholder="e.g. 365"
            onChange={(event) => setIntervalDays(event.target.value)}
          />
        </Field>

        <Field label="Last done on" error={first('lastDoneOn')}>
          <Input
            value={lastDoneOn}
            aria-label="Last done on"
            type="date"
            onChange={(event) => setLastDoneOn(event.target.value)}
          />
        </Field>

        <Field
          label="Last done at"
          hint="The reading when it was last done."
          error={first('lastDoneOdometer')}
        >
          <Input
            value={lastDoneOdometer}
            inputMode="numeric"
            aria-label="Last done at"
            placeholder={unit?.odometer === null || unit === null ? 'e.g. 500000' : `Last known ${unit.odometer}`}
            onChange={(event) => setLastDoneOdometer(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        {existing === null ? (
          <Button href="/fleet/maintenance">Cancel</Button>
        ) : (
          <Button disabled={pending || !ready} onClick={stop}>
            Stop reminding me
          </Button>
        )}
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : 'Save the schedule'}
        </Button>
      </FormActions>
    </>
  );
}
