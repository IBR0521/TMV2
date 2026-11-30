'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { matchFuel } from '@/server/actions/costs';

export type TruckChoice = { id: string; label: string };

/**
 * Putting one unmatched purchase on a truck.
 *
 * The worker matches whatever it can from the unit the card printed; this is
 * for the rest, where somebody who knows the fleet reads "117A" and knows
 * which truck that is. Choosing the truck also finds the load it was running
 * that day, so the fuel lands on the load's cost without anybody picking it
 * off a list.
 */
export function MatchFuel({ fuelId, trucks }: { fuelId: string; trucks: TruckChoice[] }) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [truckId, setTruckId] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not matched">
          {problem}
        </Notice>
      )}

      <Select
        value={truckId}
        aria-label="Truck for this purchase"
        onChange={(event) => {
          const chosen = event.target.value;
          setTruckId(chosen);
          if (chosen === '') return;

          startTransition(async () => {
            const result = await matchFuel({ fuelId, truckId: chosen });

            if (!result.ok) {
              setProblem(result.error);
              setTruckId('');
              return;
            }

            router.refresh();
          });
        }}
        disabled={pending || !ready}
      >
        <option value="">Which truck</option>
        {trucks.map((truck) => (
          <option key={truck.id} value={truck.id}>
            {truck.label}
          </option>
        ))}
      </Select>
    </>
  );
}
