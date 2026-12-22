'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  AmountRow,
  Button,
  Cell,
  CellGroup,
  CellLabel,
  Field,
  FormActions,
  FormGrid,
  Input,
  Metric,
  Notice,
  Panel,
  PanelHeader,
  Select,
  StopItem,
  SummaryStrip,
} from '@/ui';
import { isUsTimezone, US_TIMEZONES, type UsTimezone } from '@/domain/facilities';
import { chargeKindLabel } from '@/domain/load';
import { draftRateCents, type DraftStop } from '@/domain/rate-con';
import { useHydrated } from '@/client/use-hydrated';
import { confirmRateCon } from '@/server/actions/rate-con';
import type { DraftView } from '@/server/services/rate-con';

/**
 * Checking what was read off a rate con, before it becomes a load.
 *
 * docs/spec/architecture.md, step 6: "The person sees the draft with uncertain
 * fields highlighted, fixes them and confirms."
 *
 * Every field the reader was unsure of is outlined and says so. The stops and
 * the broker are matched to records the carrier already has, and where there is
 * no match the choice is to add one — never a silent new facility nobody asked
 * for. The money is shown and not editable here: the lines were checked against
 * the printed total before this screen was offered, and a figure changed in
 * passing is how a load gets invoiced for the wrong amount. Charges are edited
 * on the load, where the change is deliberate and audited.
 */
type StopFields = {
  facilityId: string;
  timezone: UsTimezone;
  apptStart: string;
  apptEnd: string;
  reference: string;
};

function placeOf(stop: DraftStop): string {
  const place = [stop.city, stop.state].filter((part) => part !== null).join(', ');
  return [stop.address, place, stop.zip].filter((part) => part !== null && part !== '').join(' · ');
}

export function ReviewDraft({
  view,
  companyTimezone,
}: {
  view: DraftView;
  companyTimezone: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const draft = view.draft!;
  const unsure = new Set(draft.uncertain);

  const [customerId, setCustomerId] = useState(view.matchedCustomerId ?? '');
  const [brokerRef, setBrokerRef] = useState(draft.brokerRef ?? '');
  const [totalMiles, setTotalMiles] = useState(draft.totalMiles === null ? '' : String(draft.totalMiles));
  const [stops, setStops] = useState<StopFields[]>(
    view.stops.map((choice) => ({
      facilityId: choice.facilityId ?? '',
      // A dock the document names but the carrier does not have yet needs a
      // zone, and the office's own is the likeliest. The field is on screen
      // for exactly that reason: an appointment in the wrong zone is a missed
      // appointment (src/domain/facilities.ts).
      timezone: isUsTimezone(companyTimezone) ? companyTimezone : 'America/Chicago',
      apptStart: choice.stop.apptStart ?? '',
      apptEnd: choice.stop.apptEnd ?? '',
      reference: choice.stop.reference ?? '',
    })),
  );

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function setStop(index: number, patch: Partial<StopFields>) {
    setStops((current) =>
      current.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)),
    );
  }

  function confirm() {
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await confirmRateCon({
        documentId: view.documentId,
        customerId,
        brokerRef,
        totalMiles,
        stops: stops.map((stop) => ({
          facilityId: stop.facilityId,
          timezone: stop.timezone,
          apptStart: stop.apptStart,
          apptEnd: stop.apptEnd,
          reference: stop.reference,
        })),
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      router.push(`/loads/${result.data.loadId}`);
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const rate = draftRateCents(draft);
  const named = draft.brokerName ?? 'the broker on this document';

  return (
    <>
      {!view.standIn ? null : (
        <Notice tone="warning" label="Not read">
          Nothing on this screen came off your document. Document reading is not switched on, so
          these figures are a stand-in that lets the screen be used. Do not save it as a real load.
        </Notice>
      )}

      {view.duplicate === null ? null : (
        <Notice tone="warning" label="Already a load">
          Load #{view.duplicate.loadNumber} already carries the reference {draft.brokerRef}. If this
          is the same job, work on that load instead of making a second one.
        </Notice>
      )}

      <SummaryStrip>
        <Metric label="Rate" value={<Amount cents={rate} />} />
        <Metric
          label="Miles"
          value={draft.totalMiles === null ? 'Not stated' : draft.totalMiles.toLocaleString('en-US')}
        />
        <Metric label="Stops" value={draft.stops.length} />
      </SummaryStrip>

      {error === null ? null : (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      )}

      <Panel label="Broker">
        <PanelHeader title="Who the load is for" />

        <FormGrid columns={3}>
          <Field
            label="Customer"
            uncertain={unsure.has('brokerName')}
            error={first('customerId')}
            hint={
              view.matchedCustomerId === null
                ? 'Not on your list yet.'
                : 'Matched on their MC number or name.'
            }
          >
            <Select
              value={customerId}
              aria-label="Customer"
              onChange={(event) => setCustomerId(event.target.value)}
            >
              <option value="">
                {draft.brokerName === null ? 'Leave blank for now' : `Add ${named}`}
              </option>
              {view.customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Their reference"
            uncertain={unsure.has('brokerRef')}
            error={first('brokerRef')}
            hint="Two rate cons with the same one are the same load."
          >
            <Input
              value={brokerRef}
              aria-label="Their reference"
              onChange={(event) => setBrokerRef(event.target.value)}
            />
          </Field>

          <Field
            label="Total miles"
            uncertain={unsure.has('totalMiles')}
            error={first('totalMiles')}
            hint="From the document, not worked out."
          >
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
        <PanelHeader title="Stops" count={draft.stops.length} />

        {view.stops.map((choice, index) => {
          const fields = stops[index]!;
          const creating = fields.facilityId === '';

          return (
            <StopItem
              key={index}
              number={index + 1}
              state="upcoming"
              label={choice.stop.type === 'pickup' ? 'Pickup' : 'Delivery'}
              title={choice.stop.name ?? 'Not named on the document'}
              detail={
                <>
                  <div>{placeOf(choice.stop) || 'No address on the document'}</div>

                  <FormGrid columns={3}>
                    <Field
                      label="Dock"
                      error={first(`stops.${index}.facilityId`)}
                      hint={
                        choice.facilityId === null
                          ? 'Not one of your facilities yet.'
                          : 'Matched to a facility you have.'
                      }
                    >
                      <Select
                        value={fields.facilityId}
                        aria-label={`Facility for stop ${index + 1}`}
                        onChange={(event) => setStop(index, { facilityId: event.target.value })}
                      >
                        <option value="">
                          {choice.stop.name === null
                            ? 'No facility'
                            : `Add ${choice.stop.name}`}
                        </option>
                        {view.facilities.map((facility) => (
                          <option key={facility.id} value={facility.id}>
                            {facility.name}
                          </option>
                        ))}
                      </Select>
                    </Field>

                    <Field
                      label="Appointment"
                      uncertain={unsure.has(`stops.${index}.apptStart`)}
                      error={first(`stops.${index}.apptStart`)}
                      hint={`The time at ${choice.stop.city ?? 'this dock'}.`}
                    >
                      <Input
                        type="datetime-local"
                        value={fields.apptStart}
                        aria-label={`Appointment for stop ${index + 1}`}
                        onChange={(event) => setStop(index, { apptStart: event.target.value })}
                      />
                    </Field>

                    <Field
                      label="Window ends"
                      uncertain={unsure.has(`stops.${index}.apptEnd`)}
                      error={first(`stops.${index}.apptEnd`)}
                      hint="Leave empty if the document gives one time."
                    >
                      <Input
                        type="datetime-local"
                        value={fields.apptEnd}
                        aria-label={`Window end for stop ${index + 1}`}
                        onChange={(event) => setStop(index, { apptEnd: event.target.value })}
                      />
                    </Field>

                    <Field
                      label="Their number for this stop"
                      uncertain={unsure.has(`stops.${index}.reference`)}
                      error={first(`stops.${index}.reference`)}
                    >
                      <Input
                        value={fields.reference}
                        aria-label={`Reference for stop ${index + 1}`}
                        onChange={(event) => setStop(index, { reference: event.target.value })}
                      />
                    </Field>

                    {!creating ? null : (
                      <Field
                        label="Time zone of this dock"
                        error={first(`stops.${index}.timezone`)}
                        hint="The appointment above is a time at this dock, so this has to be right."
                      >
                        <Select
                          value={fields.timezone}
                          aria-label={`Time zone for stop ${index + 1}`}
                          onChange={(event) => {
                            const zone = event.target.value;
                            if (isUsTimezone(zone)) setStop(index, { timezone: zone });
                          }}
                        >
                          {US_TIMEZONES.map((zone) => (
                            <option key={zone.zone} value={zone.zone}>
                              {zone.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                  </FormGrid>
                </>
              }
            />
          );
        })}
      </Panel>

      <Panel label="What it pays">
        <PanelHeader title="What it pays" />
        <CellGroup>
          <Cell>
            <CellLabel>As the document prints it</CellLabel>
            {draft.charges.length === 0 ? (
              <AmountRow label="Linehaul" cents={rate} />
            ) : (
              draft.charges.map((charge, index) => (
                <AmountRow
                  key={index}
                  label={charge.description ?? chargeKindLabel(charge.kind)}
                  cents={charge.amountCents}
                />
              ))
            )}
            <AmountRow label="Rate" cents={rate} total />
          </Cell>
          <Cell>
            <CellLabel>Changing a charge</CellLabel>
            <div className="text-text-secondary">
              These go on the load as they are. Add, correct or remove a line on the load itself,
              where the change is recorded against your name.
            </div>
          </Cell>
        </CellGroup>

        <FormActions>
          <Button variant="ghost" href="/loads/new">
            Type it in instead
          </Button>
          <Button variant="primary" disabled={pending || !ready} onClick={confirm}>
            {pending ? 'Saving' : 'Save as booked'}
          </Button>
        </FormActions>
      </Panel>
    </>
  );
}
