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
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { EXPENSE_CATEGORIES, expenseCategoryLabel } from '@/server/services/costs';
import type { ExpenseRow } from '@/server/services/costs';
import { removeExpense, saveExpense } from '@/server/actions/costs';

export type Pickable = { id: string; label: string };

/**
 * Adding a cost, or changing one (opened from Edit on its row; the page keys
 * this form by the cost, so each opens with its own values).
 *
 * The two flags are a choice rather than two switches, because a cost cannot
 * be both paid back to a driver and charged to them, and a screen that lets
 * somebody tick both is a screen that creates work for the person who finds
 * it a month later.
 */
export function ExpenseForm({
  trucks,
  drivers,
  today,
  editing = null,
}: {
  trucks: Pickable[];
  drivers: Pickable[];
  today: string;
  editing?: ExpenseRow | null;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [category, setCategory] = useState<string>(editing?.category ?? 'tolls');
  const [spentOn, setSpentOn] = useState(editing?.spentOn ?? today);
  const [amount, setAmount] = useState(editing === null ? '' : (editing.amountCents / 100).toFixed(2));
  const [vendor, setVendor] = useState(editing?.vendor ?? '');
  const [truckId, setTruckId] = useState(editing?.truckId ?? '');
  const [driverId, setDriverId] = useState(editing?.driverId ?? '');
  const [whose, setWhose] = useState<'carrier' | 'reimburse' | 'deduct'>(
    editing?.reimburseDriver ? 'reimburse' : editing?.deductDriver ? 'deduct' : 'carrier',
  );

  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [said, setSaid] = useState<string | null>(null);

  const first = (key: string): string | undefined => fieldErrors[key]?.[0];

  function save() {
    setProblem(null);
    setFieldErrors({});
    setSaid(null);

    startTransition(async () => {
      const result = await saveExpense({
        id: editing?.id,
        // Neither is on this form, so a change keeps what the cost had.
        loadId: editing?.loadId ?? '',
        note: editing?.note ?? '',
        category: category as (typeof EXPENSE_CATEGORIES)[number],
        spentOn,
        amount,
        vendor,
        truckId,
        driverId,
        reimburseDriver: whose === 'reimburse',
        deductDriver: whose === 'deduct',
      });

      if (!result.ok) {
        setProblem(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      if (editing !== null) {
        router.replace('/costs');
        router.refresh();
        return;
      }

      setAmount('');
      setVendor('');
      setSaid('Added.');
      router.refresh();
    });
  }

  function remove() {
    if (editing === null) return;
    setProblem(null);
    startTransition(async () => {
      const result = await removeExpense({ expenseId: editing.id });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      router.replace('/costs');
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
      {said === null ? null : <Notice label="Saved">{said}</Notice>}

      <FormGrid columns={3}>
        <Field label="What for" error={first('category')}>
          <Select
            value={category}
            aria-label="What for"
            onChange={(event) => setCategory(event.target.value)}
          >
            {EXPENSE_CATEGORIES.map((entry) => (
              <option key={entry} value={entry}>
                {expenseCategoryLabel(entry)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Spent on" error={first('spentOn')}>
          <Input
            value={spentOn}
            aria-label="Spent on"
            type="date"
            placeholder={today}
            onChange={(event) => setSpentOn(event.target.value)}
          />
        </Field>

        <Field label="Amount" hint="Dollars." error={first('amount')}>
          <Input
            value={amount}
            inputMode="decimal"
            aria-label="Amount"
            placeholder="0.00"
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>

        <Field label="Who was paid" error={first('vendor')}>
          <Input
            value={vendor}
            aria-label="Who was paid"
            placeholder="Who took the money"
            onChange={(event) => setVendor(event.target.value)}
          />
        </Field>

        <Field label="Truck" hint="Leave empty for a cost of the fleet's.">
          <Select
            value={truckId}
            aria-label="Truck"
            onChange={(event) => setTruckId(event.target.value)}
          >
            <option value="">No truck</option>
            {trucks.map((truck) => (
              <option key={truck.id} value={truck.id}>
                {truck.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Driver">
          <Select
            value={driverId}
            aria-label="Driver"
            onChange={(event) => setDriverId(event.target.value)}
          >
            <option value="">No driver</option>
            {drivers.map((driver) => (
              <option key={driver.id} value={driver.id}>
                {driver.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Whose cost is it" hint="Reimbursed or charged on the next settlement.">
          <Select
            value={whose}
            aria-label="Whose cost is it"
            onChange={(event) =>
              setWhose(event.target.value as 'carrier' | 'reimburse' | 'deduct')
            }
          >
            <option value="carrier">The carrier&rsquo;s</option>
            <option value="reimburse">The driver paid — pay them back</option>
            <option value="deduct">The driver&rsquo;s — take it off their pay</option>
          </Select>
        </Field>
      </FormGrid>

      <FormActions>
        {editing === null ? null : (
          <>
            <Button disabled={pending || !ready} onClick={remove}>
              Remove
            </Button>
            <Button href="/costs">Cancel</Button>
          </>
        )}
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : editing === null ? 'Add the cost' : 'Save changes'}
        </Button>
      </FormActions>
    </>
  );
}
