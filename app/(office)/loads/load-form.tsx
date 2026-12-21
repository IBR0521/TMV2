'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Select, Textarea } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { saveLoad } from '@/server/actions/loads';

/**
 * One form for a new load and for editing one (CLAUDE.md rule 7).
 *
 * It covers what a load is, not what happens to it: the stops, the charges and
 * the status all live on the load page, because a load with no stops is a
 * perfectly good draft and pretending otherwise would make the form refuse
 * the first thing a dispatcher wants to do with a rate con.
 */
export type LoadDraft = {
  id: string;
  customerId: string | null;
  brokerRef: string | null;
  totalMiles: number | null;
  emptyMiles: number | null;
  notes: string | null;
};

export function LoadForm({
  load,
  customers,
  prefill,
  fromDocumentId,
  inPlace,
  onDone,
}: {
  load?: LoadDraft;
  customers: { id: string; name: string }[];
  /**
   * What a refused reading managed to find, for a load being typed in after
   * it. Not the same as `load`: this is still a new load, so it saves and
   * navigates like one. It only means the person starts from what the model
   * read instead of from nothing.
   */
  prefill?: Partial<Omit<LoadDraft, 'id'>>;
  /** That document, so the file ends up on the load as the screen promises. */
  fromDocumentId?: string;
  /**
   * The form is a panel on the load's own page rather than a screen of its
   * own. Two things change: Save stops being the primary button, because the
   * screen's primary is the next thing that happens to the load (KIT.md — one
   * per screen), and Cancel puts the fields back instead of linking to the
   * page everybody is already standing on.
   */
  inPlace?: boolean;
  /** In place: called after a save goes through, and on Cancel, to go back to reading. */
  onDone?: () => void;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const start = load ?? prefill;

  const [customerId, setCustomerId] = useState(start?.customerId ?? '');
  const [brokerRef, setBrokerRef] = useState(start?.brokerRef ?? '');
  const [totalMiles, setTotalMiles] = useState(
    start?.totalMiles === null || start?.totalMiles === undefined ? '' : String(start.totalMiles),
  );
  const [emptyMiles, setEmptyMiles] = useState(
    start?.emptyMiles === null || start?.emptyMiles === undefined ? '' : String(start.emptyMiles),
  );
  const [notes, setNotes] = useState(start?.notes ?? '');

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function putItBack() {
    setCustomerId(start?.customerId ?? '');
    setBrokerRef(start?.brokerRef ?? '');
    setTotalMiles(
      start?.totalMiles === null || start?.totalMiles === undefined ? '' : String(start.totalMiles),
    );
    setEmptyMiles(
      start?.emptyMiles === null || start?.emptyMiles === undefined ? '' : String(start.emptyMiles),
    );
    setNotes(start?.notes ?? '');
    setError(null);
    setFieldErrors({});
  }

  function save() {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await saveLoad({
        id: load?.id,
        customerId,
        brokerRef,
        totalMiles,
        emptyMiles,
        notes,
        fromDocumentId,
      });

      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      if (load === undefined) router.push(`/loads/${result.data.loadId}`);
      else {
        router.refresh();
        onDone?.();
      }
    });
  }

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];
  const general = Object.keys(fieldErrors).length === 0 ? error ?? undefined : undefined;

  return (
    <>
      <FormGrid>
        <Field label="Customer" error={first('customerId') ?? general}>
          <Select
            value={customerId}
            aria-label="Customer"
            onChange={(event) => setCustomerId(event.target.value)}
          >
            <option value="">Not chosen yet</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Broker reference"
          hint="Their number for this load. Two rate cons with the same one are the same load."
          error={first('brokerRef')}
        >
          <Input
            value={brokerRef}
            onChange={(event) => setBrokerRef(event.target.value)}
            placeholder="e.g. NL-883102"
            aria-label="Broker reference"
          />
        </Field>

        <Field
          label="Total miles"
          hint="Loaded miles for the trip, from the rate con or typed in."
          error={first('totalMiles')}
        >
          <Input
            value={totalMiles}
            onChange={(event) => setTotalMiles(event.target.value)}
            placeholder="e.g. 790"
            aria-label="Total miles"
          />
        </Field>

        <Field label="Empty miles" hint="Deadhead to the pickup." error={first('emptyMiles')}>
          <Input
            value={emptyMiles}
            onChange={(event) => setEmptyMiles(event.target.value)}
            placeholder="e.g. 42"
            aria-label="Empty miles"
          />
        </Field>
      </FormGrid>

      <FormGrid columns={1}>
        <Field label="Notes" hint="What dispatch needs to remember about this one." error={first('notes')}>
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="e.g. Reefer at 34F. Lumper paid by the broker."
            aria-label="Notes"
          />
        </Field>
      </FormGrid>

      <FormActions>
        {inPlace ? (
          <Button
            disabled={pending}
            onClick={() => {
              putItBack();
              onDone?.();
            }}
          >
            Cancel
          </Button>
        ) : (
          <Button href={load === undefined ? '/loads' : `/loads/${load.id}`}>Cancel</Button>
        )}
        <Button
          variant={inPlace ? undefined : 'primary'}
          disabled={pending || !ready}
          onClick={save}
        >
          {pending ? 'Saving' : load === undefined ? 'Create load' : 'Save'}
        </Button>
      </FormActions>
    </>
  );
}
