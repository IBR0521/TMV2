'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AddressInput,  AmountInput,
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Panel,
  PanelHeader,
  Select,
  StopItem,
  Textarea,
} from '@/ui';
import { CUSTOMER_TYPES, customerTypeLabel, type CustomerType } from '@/domain/customers';
import { dollarsOf, parseMoneyToCents, perMileCents } from '@/domain/load';
import { US_TIMEZONES, zoneForState } from '@/domain/facilities';
import { suggestAddresses } from '@/client/address-search';
import type { AddressChoice } from '@/domain/address';
import { useHydrated } from '@/client/use-hydrated';
import { typeInLoad } from '@/server/actions/loads';

/**
 * A load typed in whole: who, the rate, and every stop.
 *
 * This is the way to add a load that does not depend on anything else
 * working — not the reader, not the worker. A new customer or place is typed
 * in right here.
 *
 * Stops are a list, as many as the load has (owner, 20 December 2026: one
 * delivery, save, come back for the next, was a waste of time). The editor
 * under the list stays open after "Add delivery", empty and ready for the
 * next one. Pickups always sit above deliveries.
 *
 * When the reader found stops but the checks refused the reading, the list
 * starts with all of them, matched to saved places or as new places off the
 * document, so the only thing left to type is what the document did not have.
 *
 * Save as booked is the one primary button. Save as draft asks for nothing.
 */
type Option = { id: string; name: string };
type Kind = 'pickup' | 'delivery';

export type TypedStopDraft = {
  type: Kind;
  /** A saved facility id, "new", or "" for not decided yet. */
  place: string;
  name: string;
  address: string;
  timezone: string;
  appt: string;
  /** The latest the truck can be at the dock, as typed, or "". */
  deadline?: string;
  /** Where a picked address suggestion is; typing over the address forgets it. */
  pin?: { lat: number; lng: number } | null;
  /** A date with no time, from the paper: the whole of that day. */
  allDay?: boolean;
  reference: string;
};

export type TypeItInPrefill = {
  customerId?: string | null;
  /** The broker the document names, when it is nobody on the customer list yet. */
  newCustomerName?: string | null;
  brokerRef?: string | null;
  totalMiles?: number | null;
  rate?: string;
  stops?: TypedStopDraft[];
};

type ListedStop = TypedStopDraft & { key: number };

const KIND_WORD: Record<Kind, string> = { pickup: 'Pickup', delivery: 'Delivery' };

function pickupsFirst<T extends { type: Kind }>(stops: readonly T[]): T[] {
  return [...stops.filter((stop) => stop.type === 'pickup'), ...stops.filter((stop) => stop.type === 'delivery')];
}

/** "Dec 18, 09:00" from "2026-12-18T09:00": the dock's own clock, as typed. "Dec 22 · any time" for a date alone. */
function apptWords(appt: string, allDay = false): string {
  const [day, time] = appt.split('T');
  const at = new Date(`${day}T00:00:00Z`);
  if (day === undefined || Number.isNaN(at.getTime())) return 'No appointment';
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(at);
  if (allDay) return `${date} · any time`;
  return time === undefined ? date : `${date}, ${time.slice(0, 5)}`;
}

/** "Dec 22, 08:00 · by Dec 22, 17:00", "By Dec 22, 17:00", or the appointment alone. */
function timeWords(stop: TypedStopDraft): string {
  const deadline = stop.deadline ?? '';
  if (stop.appt === '' && deadline === '') return 'No appointment';
  if (stop.appt === '') return `By ${apptWords(deadline)}`;
  const start = apptWords(stop.appt, stop.allDay === true);
  return deadline === '' ? start : `${start} · by ${apptWords(deadline)}`;
}

/** Nothing in the editor worth keeping. */
function isBlank(stop: TypedStopDraft): boolean {
  return stop.place === '' && stop.appt === '' && (stop.deadline ?? '') === '' && stop.reference.trim() === '';
}

export function TypeItIn({
  customers,
  facilities,
  prefill,
  fromDocumentId,
  companyTimezone,
}: {
  customers: Option[];
  facilities: Option[];
  prefill?: TypeItInPrefill;
  fromDocumentId?: string;
  companyTimezone: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const [customer, setCustomer] = useState(
    prefill?.customerId ?? (prefill?.newCustomerName ? 'new' : ''),
  );
  const [newCustomerName, setNewCustomerName] = useState(prefill?.newCustomerName ?? '');
  const [newCustomerType, setNewCustomerType] = useState<CustomerType>('broker');
  const [brokerRef, setBrokerRef] = useState(prefill?.brokerRef ?? '');
  const [rate, setRate] = useState(prefill?.rate ?? '');
  const [rateBasis, setRateBasis] = useState<'all_in' | 'per_mile'>('all_in');
  const [totalMiles, setTotalMiles] = useState(
    prefill?.totalMiles === null || prefill?.totalMiles === undefined ? '' : String(prefill.totalMiles),
  );
  const [notes, setNotes] = useState('');

  const startZone = US_TIMEZONES.some((entry) => entry.zone === companyTimezone)
    ? companyTimezone
    : 'America/Chicago';
  const blank = (type: Kind): TypedStopDraft => ({
    type,
    place: '',
    name: '',
    address: '',
    timezone: startZone,
    appt: '',
    deadline: '',
    reference: '',
  });

  const [stops, setStops] = useState<ListedStop[]>(() =>
    pickupsFirst(prefill?.stops ?? []).map((stop, index) => ({ ...stop, key: index })),
  );
  const [nextKey, setNextKey] = useState((prefill?.stops ?? []).length);
  const nextKind = (list: readonly TypedStopDraft[]): Kind =>
    list.some((stop) => stop.type === 'pickup') ? 'delivery' : 'pickup';
  const [draft, setDraft] = useState<TypedStopDraft>(() => blank(nextKind(prefill?.stops ?? [])));
  /** The listed stop being changed in the editor, or null when adding. */
  const [editingKey, setEditingKey] = useState<number | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const placeName = (stop: TypedStopDraft): string =>
    stop.place === 'new'
      ? stop.name || 'A new place'
      : (facilities.find((facility) => facility.id === stop.place)?.name ?? 'Where: not decided yet');

  /** Why the editor's stop cannot go on the list yet, or null. */
  function problemWith(stop: TypedStopDraft): string | null {
    if (stop.place === 'new') {
      if (stop.name.trim() === '') return 'Enter the name of the place.';
      if (stop.address.trim() === '') return 'Enter the address.';
    }
    return null;
  }

  function putDraft() {
    const problem = problemWith(draft);
    if (problem !== null) {
      setDraftError(problem);
      return;
    }
    setDraftError(null);
    if (editingKey !== null) {
      setStops((list) =>
        pickupsFirst(list.map((stop) => (stop.key === editingKey ? { ...draft, key: editingKey } : stop))),
      );
      setEditingKey(null);
      setDraft(blank(nextKind(stops)));
      return;
    }
    const added = [...stops, { ...draft, key: nextKey }];
    setStops(pickupsFirst(added));
    setNextKey(nextKey + 1);
    // Ready for the next one: once there is a pickup, that is a delivery,
    // and delivery after delivery after that.
    setDraft(blank(nextKind(added)));
  }

  function edit(stop: ListedStop) {
    setDraftError(null);
    setEditingKey(stop.key);
    setDraft({ ...stop });
  }

  function cancelEdit() {
    setDraftError(null);
    setEditingKey(null);
    setDraft(blank(nextKind(stops)));
  }

  function remove(key: number) {
    const left = stops.filter((stop) => stop.key !== key);
    setStops(left);
    if (editingKey === key) {
      setEditingKey(null);
      setDraft(blank(nextKind(left)));
    }
  }

  function save(book: boolean) {
    setError(null);
    setFieldErrors({});

    // A stop typed into the editor but not added yet is still meant: it goes
    // with the rest rather than being lost on the way to the load.
    let list: TypedStopDraft[] = stops;
    if (editingKey !== null) {
      list = stops.map((stop) => (stop.key === editingKey ? draft : stop));
    } else if (!isBlank(draft)) {
      const problem = problemWith(draft);
      if (problem !== null) {
        setDraftError(problem);
        return;
      }
      list = [...stops, draft];
    }
    const ordered = pickupsFirst(list);

    startTransition(async () => {
      const result = await typeInLoad({
        customer,
        newCustomerName,
        newCustomerType,
        brokerRef,
        rate,
        rateBasis,
        totalMiles,
        notes,
        stops: ordered.map((stop) => ({
          type: stop.type,
          place: stop.place,
          name: stop.name,
          address: stop.address,
          timezone: stop.timezone,
          appt: stop.appt,
          deadline: stop.deadline ?? '',
          allDay: stop.allDay === true,
          pin: stop.pin ?? null,
          reference: stop.reference,
        })),
        book,
        fromDocumentId,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      router.push(`/loads/${result.data.loadId}`);
    });
  }

  const setD = (patch: Partial<TypedStopDraft>) => setDraft({ ...draft, ...patch });
  const general = Object.keys(fieldErrors).length === 0 ? (error ?? undefined) : undefined;

  // Stop problems from the server, said once, in words, under the list.
  const stopProblems = Object.entries(fieldErrors)
    .filter(([key]) => key === 'stops' || key.startsWith('stops.'))
    .flatMap(([key, messages]) => {
      const index = Number(key.split('.')[1]);
      if (Number.isNaN(index)) return messages;
      const stop = pickupsFirst(stops)[index];
      const which = stop === undefined ? `Stop ${index + 1}` : `Stop ${index + 1} (${placeName(stop)})`;
      return messages.map((message) => `${which}: ${message}`);
    });

  // By the mile, the total is worked out where it is typed, so nobody books
  // $2.80 for 2,201 miles by mistake again.
  const rateCentsTyped = rate.trim() === '' ? null : parseMoneyToCents(rate);
  const milesTyped = /^\d[\d,]*$/.test(totalMiles.trim()) ? Number(totalMiles.replace(/,/g, '')) : null;
  const rateHint =
    rateBasis === 'all_in'
      ? 'What the customer pays for the whole load. Extras go on the load.'
      : rateCentsTyped === null
        ? 'Per mile, times the total miles.'
        : milesTyped === null || milesTyped === 0
          ? 'Enter the total miles to work out the load.'
          : `${milesTyped.toLocaleString('en-US')} mi × ${dollarsOf(rateCentsTyped)} = ${dollarsOf(perMileCents(rateCentsTyped, milesTyped))}`;

  const pickups = stops.filter((stop) => stop.type === 'pickup').length;
  const deliveries = stops.length - pickups;
  const adding = editingKey === null;
  const kindWord = KIND_WORD[draft.type];

  return (
    <>
      <Panel label="Customer and rate">
        <PanelHeader title="Customer and rate" />
        <FormGrid>
          <Field label="Customer" error={first('customer') ?? general}>
            <Select value={customer} aria-label="Customer" onChange={(event) => setCustomer(event.target.value)}>
              <option value="">Not decided yet</option>
              {customers.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
              <option value="new">A new customer…</option>
            </Select>
          </Field>

          {customer === 'new' ? (
            <>
              <Field label="Customer name" error={first('newCustomerName')}>
                <Input
                  value={newCustomerName}
                  aria-label="Customer name"
                  onChange={(event) => setNewCustomerName(event.target.value)}
                />
              </Field>
              <Field label="Broker or shipper">
                <Select
                  value={newCustomerType}
                  aria-label="Broker or shipper"
                  onChange={(event) => setNewCustomerType(event.target.value as CustomerType)}
                >
                  {CUSTOMER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {customerTypeLabel(type)}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          ) : null}

          <Field label="Rate" hint={rateHint} error={first('rate')}>
            <AmountInput
              value={rate}
              aria-label="Rate"
              placeholder="0.00"
              onChange={(event) => setRate(event.target.value)}
            />
          </Field>

          <Field label="The rate is">
            <Select
              value={rateBasis}
              aria-label="The rate is"
              onChange={(event) => setRateBasis(event.target.value as 'all_in' | 'per_mile')}
            >
              <option value="all_in">For the whole load</option>
              <option value="per_mile">Per mile</option>
            </Select>
          </Field>

          <Field label="Load or order number" hint="Theirs, as it goes on the invoice." error={first('brokerRef')}>
            <Input value={brokerRef} aria-label="Broker reference" onChange={(event) => setBrokerRef(event.target.value)} />
          </Field>

          <Field label="Total miles" error={first('totalMiles')}>
            <Input
              value={totalMiles}
              inputMode="numeric"
              aria-label="Total miles"
              onChange={(event) => setTotalMiles(event.target.value)}
            />
          </Field>
        </FormGrid>
      </Panel>

      <Panel label="Stops">
        <PanelHeader
          title="Stops"
          count={
            stops.length === 0
              ? undefined
              : `${pickups} pickup${pickups === 1 ? '' : 's'} · ${deliveries} deliver${deliveries === 1 ? 'y' : 'ies'}`
          }
        />

        {pickupsFirst(stops).map((stop, index) => (
          <StopItem
            key={stop.key}
            number={index + 1}
            state="upcoming"
            label={`${KIND_WORD[stop.type]} · ${timeWords(stop)}`}
            title={placeName(stop)}
            detail={
              [
                stop.place === 'new' ? `New place · ${stop.address}` : null,
                stop.reference === '' ? null : `Ref ${stop.reference}`,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
            }
            aside={
              <>
                <Button
                  size="sm"
                  aria-label={`Edit stop ${index + 1}`}
                  disabled={pending || !ready || editingKey === stop.key}
                  onClick={() => edit(stop)}
                >
                  {editingKey === stop.key ? 'Editing' : 'Edit'}
                </Button>
                <Button
                  size="sm"
                  aria-label={`Remove stop ${index + 1}`}
                  disabled={pending || !ready}
                  onClick={() => remove(stop.key)}
                >
                  Remove
                </Button>
              </>
            }
          />
        ))}

        {stopProblems.length === 0 ? null : (
          <Notice tone="warning" label="Stops">
            {stopProblems.join(' ')}
          </Notice>
        )}

        <FormGrid>
          <Field label="Pickup or delivery">
            <Select
              value={draft.type}
              aria-label="Pickup or delivery"
              onChange={(event) => setD({ type: event.target.value as Kind })}
            >
              <option value="pickup">Pickup</option>
              <option value="delivery">Delivery</option>
            </Select>
          </Field>

          <Field
            label="Where"
            hint={draft.place === 'new' ? 'Saved as a place, so next time it is in the list.' : undefined}
            error={draftError ?? undefined}
          >
            <Select value={draft.place} aria-label="Stop place" onChange={(event) => setD({ place: event.target.value })}>
              <option value="">Not decided yet</option>
              {facilities.map((facility) => (
                <option key={facility.id} value={facility.id}>
                  {facility.name}
                </option>
              ))}
              <option value="new">A new place…</option>
            </Select>
          </Field>

          {draft.place === 'new' ? (
            <>
              <Field label="Name of the place">
                <Input
                  value={draft.name}
                  aria-label="Stop name"
                  placeholder="Sysco Houston DC"
                  onChange={(event) => setD({ name: event.target.value })}
                />
              </Field>

              <Field
                label="Address"
                hint={
                  draft.pin == null
                    ? 'Type a name or street and pick it from the list to put it on the map.'
                    : 'Picked from the list: it goes on the map where the list found it.'
                }
              >
                <AddressInput<AddressChoice>
                  value={draft.address}
                  aria-label="Stop address"
                  placeholder="Costco Woodstock, or 10710 Greens Crossing Blvd, Houston, TX"
                  onChange={(text) => setD({ address: text, pin: null })}
                  // A pick fills what it knows: the name if none is typed yet,
                  // the dock's own time zone, and where it is on the map.
                  onChoose={(choice) =>
                    setD({
                      address: choice.address,
                      pin: { lat: choice.lat, lng: choice.lng },
                      timezone: zoneForState(choice.state, draft.timezone),
                      ...(draft.name.trim() === '' && choice.label !== choice.address.split(',')[0]
                        ? { name: choice.label }
                        : {}),
                    })
                  }
                  suggest={suggestAddresses}
                />
              </Field>

              <Field label="Time zone">
                <Select
                  value={draft.timezone}
                  aria-label="Stop time zone"
                  onChange={(event) => setD({ timezone: event.target.value })}
                >
                  {US_TIMEZONES.map((entry) => (
                    <option key={entry.zone} value={entry.zone}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          ) : null}

          <Field label="Appointment" hint="The time at the dock, local to the dock.">
            <Input
              type="datetime-local"
              value={draft.appt}
              aria-label="Stop appointment"
              // A time typed in is a time: the stop is no longer "any time that day".
              onChange={(event) => setD({ appt: event.target.value, allDay: false })}
            />
          </Field>

          <Field label="Deadline" hint="The latest the truck can be there.">
            <Input
              type="datetime-local"
              value={draft.deadline ?? ''}
              aria-label="Stop deadline"
              onChange={(event) => setD({ deadline: event.target.value, allDay: false })}
            />
          </Field>

          <Field label="Their reference" hint="PU or delivery number.">
            <Input
              value={draft.reference}
              aria-label="Stop reference"
              onChange={(event) => setD({ reference: event.target.value })}
            />
          </Field>
        </FormGrid>
        <FormActions>
          {adding ? null : <Button onClick={cancelEdit}>Cancel</Button>}
          <Button disabled={pending || !ready} onClick={putDraft}>
            {adding ? `Add ${kindWord.toLowerCase()}` : 'Save stop'}
          </Button>
        </FormActions>
      </Panel>

      <Panel label="Notes and save">
        <FormGrid columns={1}>
          <Field label="Notes" hint="What dispatch needs to remember about this one." error={first('notes')}>
            <Textarea value={notes} aria-label="Notes" onChange={(event) => setNotes(event.target.value)} />
          </Field>
        </FormGrid>
        <FormActions>
          <Button href="/loads">Cancel</Button>
          <Button disabled={pending || !ready} onClick={() => save(false)}>
            Save as draft
          </Button>
          <Button variant="primary" disabled={pending || !ready} onClick={() => save(true)}>
            {pending ? 'Saving' : 'Save as booked'}
          </Button>
        </FormActions>
      </Panel>
    </>
  );
}
