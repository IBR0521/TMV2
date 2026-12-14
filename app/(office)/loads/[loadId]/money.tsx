'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  AmountInput,
  AmountRow,
  Button,
  Cell,
  CellGroup,
  CellLabel,
  Notice,
  Panel,
  PanelHeader,
  TextLink,
} from '@/ui';
import { chargeKindLabel, parseMoneyToCents } from '@/domain/load';
import { useHydrated } from '@/client/use-hydrated';
import { saveCharge } from '@/server/actions/loads';
import type { ChargeView } from './charges';

export type Estimate = {
  driverCents: number;
  fuelCents: number;
  profitCents: number;
  perMileCents: number | null;
};

/** Dollars, the way somebody would type them back in. */
const dollars = (cents: number): string => (cents / 100).toFixed(2);

/**
 * What the load earns, changed where it is read.
 *
 * Pressing Edit turns each revenue line's figure into a field in the same row,
 * in the same mono font: the number does not move, and no second panel opens
 * underneath. Adding a line or removing one still lives on the Charges tab,
 * because those need the kind and who-it-touches dropdowns — that is a form,
 * and this is a number.
 *
 * Only the lines billed to the customer are editable here. Driver pay and fuel
 * are estimates from rates per mile, not figures anybody typed, and they stay
 * that way until phases 6 and 7.
 */
export function Money({
  loadId,
  charges,
  rateCents,
  estimate,
  canEdit,
}: {
  loadId: string;
  charges: ChargeView[];
  rateCents: number;
  estimate: Estimate;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const revenue = charges.filter((charge) => charge.billCustomer);

  function start() {
    setError(null);
    setDraft(Object.fromEntries(revenue.map((charge) => [charge.id, dollars(charge.amountCents)])));
    setEditing(true);
  }

  function cancel() {
    setEditing(false);
    setDraft({});
    setError(null);
  }

  /*
   * Only what changed goes back. Saving a line the user never touched would
   * put their name in its audit trail for nothing.
   */
  function save() {
    setError(null);
    const changed = revenue.filter(
      (charge) => (draft[charge.id] ?? '') !== dollars(charge.amountCents),
    );

    if (changed.length === 0) {
      setEditing(false);
      return;
    }

    startTransition(async () => {
      for (const charge of changed) {
        const result = await saveCharge({
          id: charge.id,
          loadId,
          kind: charge.kind,
          description: charge.description ?? '',
          amount: draft[charge.id] ?? '',
          billCustomer: charge.billCustomer,
          payDriver: charge.payDriver,
        });

        if (!result.ok) {
          setError(
            `${charge.description ?? chargeKindLabel(charge.kind)}: ${
              result.fieldErrors?.amount?.[0] ?? result.error
            }`,
          );
          return;
        }
      }

      setEditing(false);
      setDraft({});
      router.refresh();
    });
  }

  /** Every figure in the draft reads as money, so a total can be trusted. */
  const parsed = revenue.map((charge) => parseMoneyToCents(draft[charge.id] ?? ''));
  const allRead = parsed.every((cents) => cents !== null);
  const liveTotal = parsed.reduce<number>((sum, cents) => sum + (cents ?? 0), 0);

  return (
    <Panel label="Money">
      <PanelHeader
        title="Money"
        action={
          !canEdit ? null : editing ? (
            <>
              <Button size="sm" onClick={cancel} disabled={pending}>
                Cancel
              </Button>
              <Button size="sm" onClick={save} disabled={pending || !allRead}>
                {pending ? 'Saving' : 'Save'}
              </Button>
            </>
          ) : revenue.length === 0 ? (
            <TextLink href={`/loads/${loadId}?tab=charges`}>Add a charge</TextLink>
          ) : (
            <Button size="sm" onClick={start} disabled={!ready}>
              Edit
            </Button>
          )
        }
      />

      {error === null ? null : (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      )}

      {editing && !allRead ? (
        <Notice tone="warning" label="Check this">
          An amount should read like 2712 or 2712.50.
        </Notice>
      ) : null}

      <CellGroup>
        <Cell>
          <CellLabel>Revenue</CellLabel>
          {revenue.map((charge) =>
            editing ? (
              <AmountRow
                key={charge.id}
                label={charge.description ?? chargeKindLabel(charge.kind)}
                amount={
                  <AmountInput
                    value={draft[charge.id] ?? ''}
                    aria-label={`${charge.description ?? chargeKindLabel(charge.kind)}, dollars`}
                    disabled={pending}
                    onChange={(event) =>
                      setDraft((was) => ({ ...was, [charge.id]: event.target.value }))
                    }
                  />
                }
              />
            ) : (
              <AmountRow
                key={charge.id}
                label={charge.description ?? chargeKindLabel(charge.kind)}
                cents={charge.amountCents}
              />
            ),
          )}
          {editing && !allRead ? (
            /* A sum that quietly counts an unreadable line as nothing is a
               wrong number wearing the right clothes. Say nothing instead. */
            <AmountRow label="Total" total amount={<span className="text-text-muted">—</span>} />
          ) : (
            <AmountRow label="Total" cents={editing ? liveTotal : rateCents} total />
          )}
        </Cell>

        <Cell>
          <CellLabel>Costs, estimated</CellLabel>
          <AmountRow label="Driver pay" cents={estimate.driverCents} />
          <AmountRow label="Fuel" cents={estimate.fuelCents} />
          <AmountRow label="Total" cents={estimate.driverCents + estimate.fuelCents} total />
        </Cell>

        <Cell basis="sm">
          <CellLabel>Profit, estimated</CellLabel>
          <Amount cents={estimate.profitCents} className="text-24 font-medium" />
          <div className="text-text-muted">
            {estimate.perMileCents === null
              ? 'Miles not entered yet'
              : `${(estimate.perMileCents / 100).toFixed(2)} per mile`}
          </div>
          <div className="text-12 text-text-muted">
            {editing
              ? 'Updates when you save.'
              : 'Driver pay and fuel are placeholders until phases 6 and 7.'}
          </div>
        </Cell>
      </CellGroup>
    </Panel>
  );
}
