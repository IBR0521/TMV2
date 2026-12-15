'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AddressInput, Button, Field, FormActions, FormGrid, Input, Select, Textarea } from '@/ui';
import type { AddressChoice } from '@/domain/address';
import { US_TIMEZONES, zoneForState } from '@/domain/facilities';
import { suggestAddresses } from '@/client/address-search';
import { useHydrated } from '@/client/use-hydrated';
import { saveFacility } from '@/server/actions/facilities';

/**
 * One form for a new facility and for editing one (CLAUDE.md rule 7).
 *
 * The time zone is chosen, not guessed: an appointment window is stored
 * against the facility's own zone from phase 3, so 08:00 means 08:00 at that
 * dock. The geocoder returns coordinates and no zone.
 *
 * The address suggests places as it is typed (src/client/address-search.ts).
 * Picking one carries its coordinates into the save, so a warehouse the
 * Census geocoder cannot find is on the map the moment it is added; typing
 * the address and ignoring the list works as it always did.
 */
export type FacilityDraft = {
  id: string;
  name: string;
  address: string;
  timezone: string;
  detentionFreeMinutes: number;
  notes: string | null;
};

export function FacilityForm({
  facility,
  companyTimezone,
}: {
  facility?: FacilityDraft;
  companyTimezone: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState(facility?.name ?? '');
  const [address, setAddress] = useState(facility?.address ?? '');
  /** Where the picked suggestion is. Typing over it forgets it. */
  const [place, setPlace] = useState<{ lat: number; lng: number } | null>(null);
  const [timezone, setTimezone] = useState(facility?.timezone ?? companyTimezone);
  const [detentionFreeMinutes, setDetentionFreeMinutes] = useState(
    String(facility?.detentionFreeMinutes ?? 120),
  );
  const [notes, setNotes] = useState(facility?.notes ?? '');

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function save() {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await saveFacility({
        id: facility?.id,
        name,
        address,
        timezone,
        detentionFreeMinutes,
        notes,
        place,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      setPlace(null);
      if (facility === undefined) {
        router.push(`/customers/facilities/${result.data.facilityId}`);
      } else {
        router.refresh();
      }
    });
  }

  /**
   * A picked place fills what it knows. The name only if nobody has typed
   * one, and the clock only for a new facility: an existing dock's zone was
   * chosen by a person, and a search result should not quietly change it.
   */
  function choose(choice: AddressChoice) {
    setPlace({ lat: choice.lat, lng: choice.lng });
    if (name.trim() === '' && choice.label !== choice.address.split(',')[0]) setName(choice.label);
    if (facility === undefined) setTimezone(zoneForState(choice.state, timezone));
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const general = Object.keys(fieldErrors).length === 0 ? error ?? undefined : undefined;

  return (
    <>
      <FormGrid>
        <Field label="Name" error={first('name') ?? general}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Northline Dallas DC"
            aria-label="Facility name"
          />
        </Field>

        <Field
          label="Address"
          hint={
            place === null
              ? 'Type a name or street and pick it from the list to put it on the map.'
              : 'Picked from the list: it goes on the map where the list found it.'
          }
          error={first('address')}
        >
          <AddressInput<AddressChoice>
            value={address}
            onChange={(text) => {
              setAddress(text);
              setPlace(null);
            }}
            onChoose={choose}
            suggest={suggestAddresses}
            placeholder="Costco Woodstock, or 4700 Sunbelt Drive, Dallas, TX"
            aria-label="Address"
          />
        </Field>

        <Field
          label="Time zone"
          hint="Appointment times are read in this zone."
          error={first('timezone')}
        >
          <Select
            value={timezone}
            aria-label="Time zone"
            onChange={(event) => setTimezone(event.target.value)}
          >
            {US_TIMEZONES.map((entry) => (
              <option key={entry.zone} value={entry.zone}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Free time"
          hint="Minutes before detention starts."
          error={first('detentionFreeMinutes')}
        >
          <Input
            value={detentionFreeMinutes}
            onChange={(event) => setDetentionFreeMinutes(event.target.value)}
            placeholder="120"
            aria-label="Free minutes before detention"
          />
        </Field>
      </FormGrid>

      <FormGrid columns={1}>
        <Field label="Notes" hint="What a driver needs to know at the gate." error={first('notes')}>
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Check in at the guard shack. Lumper paid by the broker."
            aria-label="Notes"
          />
        </Field>
      </FormGrid>

      <FormActions>
        <Button href="/customers/facilities">Cancel</Button>
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : facility === undefined ? 'Add facility' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
