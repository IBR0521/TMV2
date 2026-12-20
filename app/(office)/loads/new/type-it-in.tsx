'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AmountInput,
  Button,
  Field,
  FormActions,
  FormGrid,
  Input,
  Panel,
  PanelHeader,
  Select,
  Textarea,
} from '@/ui';
import { CUSTOMER_TYPES, customerTypeLabel, type CustomerType } from '@/domain/customers';
import { US_TIMEZONES } from '@/domain/facilities';
import { useHydrated } from '@/client/use-hydrated';
import { typeInLoad } from '@/server/actions/loads';

/**
 * A load typed in whole: who, the pickup, the delivery, the rate.
 *
 * This is the way to add a load that does not depend on anything else
 * working — not the reader, not the worker. It used to make an empty draft
 * and send the person to the load to add each stop and charge separately, from
 * places that had to be saved on another screen first; when the reader was
 * down that was the only way, and it felt like no way at all (owner's
 * walkthrough, 20 December 2026). A new customer or place is typed in right
 * here. More stops and extra charges go on the load afterwards.
 *
 * Save as booked is the one primary button. Save as draft is for a load still
 * being arranged; it asks for nothing.
 */
type Option = { id: string; name: string };

type StopState = {
  place: string;
  name: string;
  address: string;
  timezone: string;
  appt: string;
  reference: string;
};

const EMPTY_STOP: StopState = {
  place: '',
  name: '',
  address: '',
  timezone: 'America/Chicago',
  appt: '',
  reference: '',
};

export type TypeItInPrefill = {
  customerId?: string | null;
  brokerRef?: string | null;
  totalMiles?: number | null;
};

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

  const [customer, setCustomer] = useState(prefill?.customerId ?? '');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerType, setNewCustomerType] = useState<CustomerType>('broker');
  const [brokerRef, setBrokerRef] = useState(prefill?.brokerRef ?? '');
  const [rate, setRate] = useState('');
  const [totalMiles, setTotalMiles] = useState(
    prefill?.totalMiles === null || prefill?.totalMiles === undefined ? '' : String(prefill.totalMiles),
  );
  const [notes, setNotes] = useState('');
  const startZone = US_TIMEZONES.some((entry) => entry.zone === companyTimezone)
    ? companyTimezone
    : EMPTY_STOP.timezone;
  const [pickup, setPickup] = useState<StopState>({ ...EMPTY_STOP, timezone: startZone });
  const [delivery, setDelivery] = useState<StopState>({ ...EMPTY_STOP, timezone: startZone });

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  function save(book: boolean) {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await typeInLoad({
        customer,
        newCustomerName,
        newCustomerType,
        brokerRef,
        rate,
        totalMiles,
        notes,
        pickupPlace: pickup.place,
        pickupName: pickup.name,
        pickupAddress: pickup.address,
        pickupTimezone: pickup.timezone,
        pickupAppt: pickup.appt,
        pickupRef: pickup.reference,
        deliveryPlace: delivery.place,
        deliveryName: delivery.name,
        deliveryAddress: delivery.address,
        deliveryTimezone: delivery.timezone,
        deliveryAppt: delivery.appt,
        deliveryRef: delivery.reference,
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

  function stopPanel(
    prefix: 'pickup' | 'delivery',
    stop: StopState,
    change: (next: StopState) => void,
  ) {
    const title = prefix === 'pickup' ? 'Pickup' : 'Delivery';
    const set = (patch: Partial<StopState>) => change({ ...stop, ...patch });
    return (
      <Panel label={title}>
        <PanelHeader title={title} />
        <FormGrid>
          <Field
            label="Where"
            hint={stop.place === 'new' ? 'Saved as a place, so next time it is in the list.' : undefined}
            error={first(`${prefix}Place`)}
          >
            <Select
              value={stop.place}
              aria-label={`${title} place`}
              onChange={(event) => set({ place: event.target.value })}
            >
              <option value="">Not decided yet</option>
              {facilities.map((facility) => (
                <option key={facility.id} value={facility.id}>
                  {facility.name}
                </option>
              ))}
              <option value="new">A new place…</option>
            </Select>
          </Field>

          <Field label="Appointment" hint="The time at the dock, local to the dock." error={first(`${prefix}Appt`)}>
            <Input
              type="datetime-local"
              value={stop.appt}
              aria-label={`${title} appointment`}
              onChange={(event) => set({ appt: event.target.value })}
            />
          </Field>

          {stop.place === 'new' ? (
            <>
              <Field label="Name of the place" error={first(`${prefix}Name`)}>
                <Input
                  value={stop.name}
                  aria-label={`${title} name`}
                  placeholder="Sysco Houston DC"
                  onChange={(event) => set({ name: event.target.value })}
                />
              </Field>

              <Field label="Time zone" error={first(`${prefix}Timezone`)}>
                <Select
                  value={stop.timezone}
                  aria-label={`${title} time zone`}
                  onChange={(event) => set({ timezone: event.target.value })}
                >
                  {US_TIMEZONES.map((entry) => (
                    <option key={entry.zone} value={entry.zone}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Address" error={first(`${prefix}Address`)}>
                <Input
                  value={stop.address}
                  aria-label={`${title} address`}
                  placeholder="10710 Greens Crossing Blvd, Houston, TX 77038"
                  onChange={(event) => set({ address: event.target.value })}
                />
              </Field>
            </>
          ) : null}

          <Field label="Their reference" hint="PU or delivery number." error={first(`${prefix}Ref`)}>
            <Input
              value={stop.reference}
              aria-label={`${title} reference`}
              onChange={(event) => set({ reference: event.target.value })}
            />
          </Field>
        </FormGrid>
      </Panel>
    );
  }

  const general = Object.keys(fieldErrors).length === 0 ? (error ?? undefined) : undefined;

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

          <Field label="Rate" hint="What the customer pays, all in. Extras go on the load." error={first('rate')}>
            <AmountInput
              value={rate}
              aria-label="Rate"
              placeholder="0.00"
              onChange={(event) => setRate(event.target.value)}
            />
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

      {stopPanel('pickup', pickup, setPickup)}
      {stopPanel('delivery', delivery, setDelivery)}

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
