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
  Select,
} from '@/ui';
import {
  CHARGE_KINDS,
  type ChargeKind,
  chargeKindLabel,
  dollarsOf,
  parseMoneyToCents,
  perMileCents,
  perMileRateIn,
  perMileWords,
} from '@/domain/load';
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
 * are estimates from the company's rates per mile, not figures anybody typed.
 */
export function Money({
  loadId,
  charges,
  rateCents,
  totalMiles,
  estimate,
  canEdit,
}: {
  loadId: string;
  charges: ChargeView[];
  rateCents: number;
  /** The load's miles, for a linehaul paid by the mile. */
  totalMiles: number | null;
  estimate: Estimate;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  /** Linehaul lines being typed as a rate per mile rather than a total. */
  const [byMile, setByMile] = useState<Record<string, boolean>>({});
  const canByMile = totalMiles !== null && totalMiles > 0;
  const [newKind, setNewKind] = useState<ChargeKind>('linehaul');
  const [newAmount, setNewAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const revenue = charges.filter((charge) => charge.billCustomer);

  function start() {
    setError(null);
    // A line written by the mile opens as its rate per mile, the way it was typed.
    const perMile = Object.fromEntries(
      revenue.map((charge) => [charge.id, canByMile && perMileRateIn(charge.description) !== null]),
    );
    setByMile(perMile);
    setDraft(
      Object.fromEntries(
        revenue.map((charge) => {
          const rate = perMileRateIn(charge.description);
          return [charge.id, perMile[charge.id] && rate !== null ? dollars(rate) : dollars(charge.amountCents)];
        }),
      ),
    );
    setEditing(true);
  }

  /** What a line comes to and says, as it stands in the editor; null when it does not read as money. */
  function lineOf(charge: ChargeView): { cents: number; description: string | null } | null {
    const typed = parseMoneyToCents(draft[charge.id] ?? '');
    if (typed === null) return null;
    if (byMile[charge.id] && totalMiles !== null) {
      return { cents: perMileCents(typed, totalMiles), description: perMileWords(typed, totalMiles) };
    }
    // Back to a plain total: a description that only described the old per-mile sum goes with it.
    return {
      cents: typed,
      description: perMileRateIn(charge.description) === null ? charge.description : null,
    };
  }

  function cancel() {
    setEditing(false);
    setDraft({});
    setNewKind('linehaul');
    setNewAmount('');
    setError(null);
  }

  /*
   * Only what changed goes back. Saving a line the user never touched would
   * put their name in its audit trail for nothing.
   */
  function save() {
    setError(null);
    const changed = revenue.filter((charge) => {
      const line = lineOf(charge);
      return line === null || line.cents !== charge.amountCents || line.description !== charge.description;
    });

    const adding = newAmount.trim() !== '';

    if (changed.length === 0 && !adding) {
      setEditing(false);
      return;
    }

    startTransition(async () => {
      for (const charge of changed) {
        const line = lineOf(charge);
        const result = await saveCharge({
          id: charge.id,
          loadId,
          kind: charge.kind,
          description: line?.description ?? '',
          amount: line === null ? (draft[charge.id] ?? '') : dollarsOf(line.cents),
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

      /*
       * The new line last, so a failure part-way leaves the figures already
       * on the load correct rather than half-written.
       *
       * Billed to the customer and not paid to the driver, because this is
       * the Revenue column: that is what adding a line here means. A charge
       * the driver is paid, or both, is the Charges tab, where saying so is
       * the point of the form.
       */
      if (adding) {
        const result = await saveCharge({
          loadId,
          kind: newKind,
          description: '',
          amount: newAmount,
          billCustomer: true,
          payDriver: false,
        });

        if (!result.ok) {
          setError(`${chargeKindLabel(newKind)}: ${result.fieldErrors?.amount?.[0] ?? result.error}`);
          return;
        }
      }

      setEditing(false);
      setDraft({});
      setNewKind('linehaul');
      setNewAmount('');
      router.refresh();
    });
  }

  /** Every figure in the draft reads as money, so a total can be trusted. */
  const parsed = revenue.map((charge) => lineOf(charge)?.cents ?? null);
  const addedCents = newAmount.trim() === '' ? 0 : parseMoneyToCents(newAmount);
  const allRead = parsed.every((cents) => cents !== null) && addedCents !== null;
  const liveTotal =
    parsed.reduce<number>((sum, cents) => sum + (cents ?? 0), 0) + (addedCents ?? 0);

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
          ) : (
            <Button size="sm" onClick={start} disabled={!ready}>
              {revenue.length === 0 ? 'Add a charge' : 'Edit'}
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
                label={
                  charge.kind === 'linehaul' && canByMile ? (
                    <Select
                      value={byMile[charge.id] ? 'per_mile' : 'all_in'}
                      aria-label={`${chargeKindLabel(charge.kind)}, how it is paid`}
                      disabled={pending}
                      onChange={(event) =>
                        setByMile((was) => ({ ...was, [charge.id]: event.target.value === 'per_mile' }))
                      }
                    >
                      <option value="all_in">Linehaul, whole load</option>
                      <option value="per_mile">
                        Linehaul, per mile × {(totalMiles ?? 0).toLocaleString('en-US')} mi
                      </option>
                    </Select>
                  ) : (
                    charge.description ?? chargeKindLabel(charge.kind)
                  )
                }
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
          {!editing ? null : (
            /* The line being added, in the same two slots as every row above:
               what it is on the left, what it comes to on the right. Billed
               to the customer, because that is what the Revenue column means
               — a line the driver is paid, or both, is the Charges tab, where
               saying so is the point of the form. */
            <AmountRow
              label={
                <Select
                  value={newKind}
                  aria-label="What the new charge is for"
                  disabled={pending}
                  onChange={(event) => setNewKind(event.target.value as ChargeKind)}
                >
                  {CHARGE_KINDS.map((value) => (
                    <option key={value} value={value}>
                      {chargeKindLabel(value)}
                    </option>
                  ))}
                </Select>
              }
              amount={
                <AmountInput
                  value={newAmount}
                  aria-label="New charge, dollars"
                  placeholder="0.00"
                  disabled={pending}
                  onChange={(event) => setNewAmount(event.target.value)}
                />
              }
            />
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
          {/* Before fixed costs (owner, 22 December 2026): it takes off driver pay
              and fuel only, and "Profit" alone flattered it. Reports take off
              each truck's other costs as well. */}
          <CellLabel>Profit before fixed costs</CellLabel>
          <Amount cents={estimate.profitCents} className="text-24 font-medium" />
          <div className="text-text-muted">
            {estimate.perMileCents === null
              ? 'Miles not entered yet'
              : `$${(estimate.perMileCents / 100).toFixed(2)} per mile`}
          </div>
          <div className="text-12 text-text-muted">
            {editing
              ? 'Updates when you save.'
              : 'Estimated: driver pay and fuel only, from your rates per mile in Settings. Insurance, repairs and other truck costs come off in Reports.'}
          </div>
        </Cell>
      </CellGroup>
    </Panel>
  );
}
