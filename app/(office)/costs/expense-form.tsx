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
import { saveExpense } from '@/server/actions/costs';

export type Pickable = { id: string; label: string };

/**
 * Adding a cost.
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
}: {
  trucks: Pickable[];
  drivers: Pickable[];
  today: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [category, setCategory] = useState<string>('tolls');
  const [spentOn, setSpentOn] = useState(today);
  const [amount, setAmount] = useState('');
  const [vendor, setVendor] = useState('');
  const [truckId, setTruckId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [whose, setWhose] = useState<'carrier' | 'reimburse' | 'deduct'>('carrier');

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

      setAmount('');
      setVendor('');
      setSaid('Added.');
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
            placeholder={today}
            onChange={(event) => setSpentOn(event.target.value)}
          />
        </Field>

        <Field label="Amount" hint="Dollars." error={first('amount')}>
          <Input
            value={amount}
            inputMode="decimal"
            aria-label="Amount"
            placeholder="42.80"
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>

        <Field label="Who was paid" error={first('vendor')}>
          <Input
            value={vendor}
            aria-label="Who was paid"
            placeholder="Love's Travel Stop"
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
        <Button variant="primary" disabled={pending || !ready} onClick={save}>
          {pending ? 'Saving' : 'Add the cost'}
        </Button>
      </FormActions>
    </>
  );
}
