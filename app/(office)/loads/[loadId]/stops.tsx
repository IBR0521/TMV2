'use client';

import { Fragment, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  EmptyState,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Select,
  StopItem,
  Textarea,
  StatusChip,
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { canMove } from '@/domain/stop-order';
import { markStopTime, moveStop, removeStop, saveStop } from '@/server/actions/loads';

/**
 * The stops on a load, and the times the truck actually made.
 *
 * The driver app sends arrive and depart itself; the office can record them
 * here too. They are what detention is worked out from, so each one is a real
 * time somebody can correct rather than a button that stamps "now" and hopes —
 * a dispatcher entering yesterday's arrival at nine this morning would
 * otherwise write nine o'clock into the record.
 *
 * The time field only opens when somebody presses Record on the stop the
 * truck is at. It used to sit open under the stops permanently, which made
 * the load page read as a form half filled in.
 *
 * A stop is changed in place (Edit). Pickups are always above deliveries, by
 * themselves (src/domain/stop-order); Up and Down only choose the order among
 * the pickups, or among the deliveries.
 */
export type StopView = {
  id: string;
  seq: number;
  type: 'pickup' | 'delivery';
  facilityId: string | null;
  facilityName: string | null;
  apptStart: string | null;
  timezone: string;
  arrivedAt: string | null;
  departedAt: string | null;
  /** The times as a clock at this dock reads them, for the form fields. */
  arrivedWall: string;
  departedWall: string;
  nowWall: string;
  /** The appointment window as this dock's clock reads it, for editing. */
  apptStartWall: string;
  apptEndWall: string;
  reference: string | null;
  notes: string | null;
  state: 'done' | 'current' | 'upcoming';
  label: string;
  detail: string;
  /** Orange words when the stop is late or will miss its deadline. */
  warning: string | null;
};

export function Stops({
  loadId,
  stops,
  facilities,
  canEdit,
}: {
  loadId: string;
  stops: StopView[];
  facilities: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StopView | null>(null);
  const [type, setType] = useState<'pickup' | 'delivery'>(
    stops.some((stop) => stop.type === 'pickup') ? 'delivery' : 'pickup',
  );
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? '');
  const [apptStart, setApptStart] = useState('');
  const [apptEnd, setApptEnd] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const [recording, setRecording] = useState<{ stopId: string; field: 'arrived_at' | 'departed_at' } | null>(null);
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);

  function close() {
    setAdding(false);
    setEditing(null);
    setApptStart('');
    setApptEnd('');
    setReference('');
    setNotes('');
  }

  function edit(stop: StopView) {
    setError(null);
    setRecording(null);
    setEditing(stop);
    setType(stop.type);
    setFacilityId(stop.facilityId ?? '');
    setApptStart(stop.apptStartWall);
    setApptEnd(stop.apptEndWall);
    setReference(stop.reference ?? '');
    setNotes(stop.notes ?? '');
    setAdding(true);
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveStop({
        id: editing?.id,
        loadId,
        seq: editing?.seq ?? stops.length + 1,
        type,
        facilityId,
        apptStart,
        // The deadline: the latest the truck can be at the dock. It may be the
        // only time the paper gives (owner, 21 December 2026: "where do I add
        // the deadline").
        apptEnd,
        reference,
        notes,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      close();
      router.refresh();
    });
  }

  function move(stopId: string, direction: 'up' | 'down') {
    setError(null);
    startTransition(async () => {
      const result = await moveStop({ loadId, stopId, direction });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function drop(stopId: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeStop({ stopId, loadId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (editing?.id === stopId) close();
      router.refresh();
    });
  }

  function startRecording(stop: StopView, field: 'arrived_at' | 'departed_at') {
    setError(null);
    const existing = field === 'arrived_at' ? stop.arrivedWall : stop.departedWall;
    setTime(existing === '' ? stop.nowWall : existing);
    setRecording({ stopId: stop.id, field });
  }

  function record() {
    if (recording === null) return;
    setError(null);
    const { stopId, field } = recording;
    startTransition(async () => {
      const result = await markStopTime({ stopId, loadId, field, at: time });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRecording(null);
      router.refresh();
    });
  }

  // The stop the truck is at or heading to: the first one it has not left.
  const current = stops.find((stop) => stop.departedAt === null) ?? null;
  const recordingStop =
    recording === null ? null : (stops.find((stop) => stop.id === recording.stopId) ?? null);

  // The forms open under the stop they belong to, not at the bottom of the
  // list: on a load with fourteen stops, Edit on the first one used to open a
  // form thirteen stops down, off the screen, and the page looked frozen
  // (owner, 20 December 2026).
  const recordingForm =
    recording === null || recordingStop === null ? null : (
            <>
              <FormGrid columns={2}>
                <Field
                  label={
                    recording.field === 'arrived_at'
                      ? `Arrived at ${recordingStop.facilityName ?? `stop ${recordingStop.seq}`}`
                      : `Left ${recordingStop.facilityName ?? `stop ${recordingStop.seq}`}`
                  }
                  hint="The time at the dock."
                >
                  <Input
                    type="datetime-local"
                    value={time}
                    aria-label={recording.field === 'arrived_at' ? 'Arrival time' : 'Departure time'}
                    onChange={(event) => setTime(event.target.value)}
                  />
                </Field>
              </FormGrid>
              <FormActions>
                <Button disabled={pending} onClick={() => setRecording(null)}>
                  Cancel
                </Button>
                <Button disabled={pending || !ready || time === ''} onClick={record}>
                  {pending ? 'Saving' : 'Save'}
                </Button>
              </FormActions>
            </>
    );

  const editorForm = (
            <>
              <FormGrid>
                <Field label="Pickup or delivery">
                  <Select
                    value={type}
                    aria-label="Pickup or delivery"
                    onChange={(event) => setType(event.target.value as 'pickup' | 'delivery')}
                  >
                    <option value="pickup">Pickup</option>
                    <option value="delivery">Delivery</option>
                  </Select>
                </Field>

                <Field label="Where" hint="Facilities are kept once and reused.">
                  <Select
                    value={facilityId}
                    aria-label="Facility"
                    onChange={(event) => setFacilityId(event.target.value)}
                  >
                    <option value="">Not chosen yet</option>
                    {facilities.map((facility) => (
                      <option key={facility.id} value={facility.id}>
                        {facility.name}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Appointment" hint="When the dock expects the truck. Empty if they only gave a deadline.">
                  <Input
                    type="datetime-local"
                    value={apptStart}
                    aria-label="Appointment"
                    onChange={(event) => setApptStart(event.target.value)}
                  />
                </Field>

                <Field label="Deadline" hint="The latest the truck can be there.">
                  <Input
                    type="datetime-local"
                    value={apptEnd}
                    aria-label="Deadline"
                    onChange={(event) => setApptEnd(event.target.value)}
                  />
                </Field>

                <Field label="Their reference">
                  <Input
                    value={reference}
                    aria-label="Reference at this stop"
                    placeholder="e.g. PO 44182"
                    onChange={(event) => setReference(event.target.value)}
                  />
                </Field>
              </FormGrid>

              <FormGrid columns={1}>
                <Field label="Notes" hint="What the driver needs to know at the gate.">
                  <Textarea
                    value={notes}
                    aria-label="Stop notes"
                    placeholder="e.g. Check in at the guard shack."
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </Field>
              </FormGrid>

              <FormActions>
                <Button disabled={pending} onClick={close}>
                  Cancel
                </Button>
                <Button disabled={pending || !ready} onClick={save}>
                  {pending ? 'Saving' : editing === null ? `Add ${type}` : `Save stop ${editing.seq}`}
                </Button>
              </FormActions>
            </>
  );

  return (
    <>
      {stops.length === 0 ? (
        <EmptyState
          title="No stops yet"
          hint="A load needs a pickup and a delivery before it can be booked."
        />
      ) : (
        stops.map((stop, index) => (
          <Fragment key={stop.id}>
          <StopItem
            number={stop.seq}
            state={stop.state}
            label={stop.label}
            title={stop.facilityName ?? 'Facility not chosen'}
            detail={
              stop.warning === null ? (
                stop.detail
              ) : (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <StatusChip tone="warning">{stop.warning}</StatusChip>
                  {stop.detail}
                </span>
              )
            }
            aside={
              canEdit ? (
                <>
                  {current?.id === stop.id && recording === null ? (
                    <Button
                      size="sm"
                      disabled={pending || !ready}
                      onClick={() =>
                        startRecording(stop, stop.arrivedAt === null ? 'arrived_at' : 'departed_at')
                      }
                    >
                      {stop.arrivedAt === null ? 'Record arrival' : 'Record departure'}
                    </Button>
                  ) : null}
                  {stops.length < 2 ? null : (
                    <>
                      <Button
                        size="sm"
                        aria-label={`Move stop ${stop.seq} up`}
                        disabled={pending || !ready || !canMove(stops, stop.id, 'up')}
                        onClick={() => move(stop.id, 'up')}
                      >
                        Up
                      </Button>
                      <Button
                        size="sm"
                        aria-label={`Move stop ${stop.seq} down`}
                        disabled={pending || !ready || !canMove(stops, stop.id, 'down')}
                        onClick={() => move(stop.id, 'down')}
                      >
                        Down
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    aria-label={`Edit stop ${stop.seq}`}
                    disabled={pending || !ready || editing?.id === stop.id}
                    onClick={() => edit(stop)}
                  >
                    {editing?.id === stop.id ? 'Editing' : 'Edit'}
                  </Button>
                  <Button size="sm" disabled={pending || !ready} onClick={() => drop(stop.id)}>
                    Remove
                  </Button>
                </>
              ) : undefined
            }
          />
          {canEdit && recording?.stopId === stop.id ? recordingForm : null}
          {canEdit && adding && editing?.id === stop.id ? editorForm : null}
          </Fragment>
        ))
      )}

      {error === null ? null : (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      )}

      {!canEdit ? null : (
        <>
          {adding && editing === null ? (
            editorForm
          ) : adding ? null : (
            <FormActions>
              <Button
                disabled={!ready}
                onClick={() => {
                  // A load with a pickup on it almost always wants a delivery
                  // next; the state is set on opening rather than at mount, so
                  // the second stop does not default to another pickup.
                  setType(stops.some((stop) => stop.type === 'pickup') ? 'delivery' : 'pickup');
                  setAdding(true);
                }}
              >
                Add a stop
              </Button>
            </FormActions>
          )}
        </>
      )}
    </>
  );
}
