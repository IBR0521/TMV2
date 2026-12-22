'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Select,
  Textarea,
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { workOrderStatusLabel } from '@/domain/maintenance';
import { saveWorkOrder } from '@/server/actions/maintenance';

export type Unit = { id: string; label: string; kind: 'truck' | 'trailer'; odometer: number | null };
export type Service = { id: string; label: string; unitId: string };

export type WorkOrder = {
  id: string;
  unitId: string;
  scheduleId: string | null;
  description: string;
  status: 'planned' | 'in_progress' | 'done' | 'void';
  vendor: string | null;
  costCents: number;
  odometerMiles: number | null;
  openedOn: string;
  completedOn: string | null;
  note: string | null;
};

/**
 * One work order. New and edit are the same form (CLAUDE.md rule 7), which is
 * also how a planned job gets finished: change the status to Done, put in what
 * the shop charged and the reading they took, and save.
 *
 * Finishing it is what moves the money and the schedule — the service posts
 * the cost against the truck and rolls the schedule forward — so the day and
 * the cost are asked for on the same screen rather than in a second step.
 */
export function WorkOrderForm({
  units,
  services,
  today,
  existing,
}: {
  units: Unit[];
  services: Service[];
  today: string;
  existing: WorkOrder | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [unitId, setUnitId] = useState(existing?.unitId ?? units[0]?.id ?? '');
  const [scheduleId, setScheduleId] = useState(existing?.scheduleId ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [status, setStatus] = useState<'planned' | 'in_progress' | 'done'>(
    existing === null || existing.status === 'void' ? 'planned' : existing.status,
  );
  const [vendor, setVendor] = useState(existing?.vendor ?? '');
  const [cost, setCost] = useState(
    existing === null || existing.costCents === 0 ? '' : (existing.costCents / 100).toFixed(2),
  );
  const [odometer, setOdometer] = useState(
    existing?.odometerMiles === null || existing?.odometerMiles === undefined
      ? (units.find((unit) => unit.id === (existing?.unitId ?? units[0]?.id))?.odometer?.toString()
        ?? '')
      : String(existing.odometerMiles),
  );
  const [openedOn, setOpenedOn] = useState(existing?.openedOn ?? today);
  const [completedOn, setCompletedOn] = useState(existing?.completedOn ?? '');
  const [note, setNote] = useState(existing?.note ?? '');

  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  const unit = units.find((entry) => entry.id === unitId) ?? null;
  const forThisUnit = services.filter((service) => service.unitId === unitId);
  const done = status === 'done';

  function save() {
    setProblem(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await saveWorkOrder({
        id: existing?.id,
        unitType: unit?.kind ?? 'truck',
        unitId,
        scheduleId,
        description,
        status,
        vendor,
        cost,
        odometerMiles: odometer,
        openedOn,
        completedOn: done && completedOn === '' ? today : completedOn,
        note,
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
            onChange={(event) => {
              setUnitId(event.target.value);
              setScheduleId('');
            }}
          >
            {units.length === 0 ? <option value="">No units yet</option> : null}
            {units.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Against a schedule"
          hint="Finishing it rolls that schedule forward."
          error={first('scheduleId')}
        >
          <Select
            value={scheduleId}
            aria-label="Against a schedule"
            onChange={(event) => {
              setScheduleId(event.target.value);
              const picked = forThisUnit.find((service) => service.id === event.target.value);
              if (picked && description.trim() === '') setDescription(picked.label);
            }}
          >
            <option value="">Nothing scheduled — a one-off</option>
            {forThisUnit.map((service) => (
              <option key={service.id} value={service.id}>
                {service.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="What the shop is doing" error={first('description')}>
          <Input
            value={description}
            aria-label="What the shop is doing"
            placeholder="e.g. Oil change and a DOT inspection"
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>

        <Field label="Shop" error={first('vendor')}>
          <Input
            value={vendor}
            aria-label="Shop"
            placeholder="The shop"
            onChange={(event) => setVendor(event.target.value)}
          />
        </Field>

        <Field label="Status" error={first('status')}>
          <Select
            value={status}
            aria-label="Status"
            onChange={(event) =>
              setStatus(event.target.value as 'planned' | 'in_progress' | 'done')
            }
          >
            {(['planned', 'in_progress', 'done'] as const).map((entry) => (
              <option key={entry} value={entry}>
                {workOrderStatusLabel(entry)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Opened" error={first('openedOn')}>
          <Input
            value={openedOn}
            aria-label="Opened"
            type="date"
            placeholder={today}
            onChange={(event) => setOpenedOn(event.target.value)}
          />
        </Field>

        <Field
          label="Finished"
          hint={done ? 'The day the truck came out.' : 'Left empty until it is done.'}
          error={first('completedOn')}
        >
          <Input
            value={completedOn}
            aria-label="Finished"
            type="date"
            placeholder={done ? today : ''}
            onChange={(event) => setCompletedOn(event.target.value)}
          />
        </Field>

        <Field
          label="Cost"
          hint={done ? 'Posted against the truck as a repair.' : 'The quote, if there is one.'}
          error={first('cost')}
        >
          <Input
            value={cost}
            inputMode="decimal"
            aria-label="Cost"
            placeholder="0.00"
            onChange={(event) => setCost(event.target.value)}
          />
        </Field>

        <Field
          label="Odometer"
          hint="The reading the shop took. Rolls the truck and the schedule forward."
          error={first('odometerMiles')}
        >
          <Input
            value={odometer}
            inputMode="numeric"
            aria-label="Odometer"
            placeholder={unit?.odometer === null || unit === null ? '' : `Last known ${unit.odometer}`}
            onChange={(event) => setOdometer(event.target.value)}
          />
        </Field>

        <Field label="Note" error={first('note')}>
          <Textarea
            value={note}
            aria-label="Note"
            rows={2}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button href="/fleet/maintenance">Cancel</Button>
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : done ? 'Finish the work order' : 'Save the work order'}
        </Button>
      </FormActions>
    </>
  );
}
