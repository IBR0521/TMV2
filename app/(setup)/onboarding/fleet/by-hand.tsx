'use client';

import { useRouter } from 'next/navigation';
import { Panel, PanelHeader } from '@/ui';
import { DriverForm } from '../../../(office)/fleet/drivers/driver-form';
import { TruckForm } from '../../../(office)/fleet/units/unit-form';
import type { DriverOption } from '../../../(office)/fleet/units/unit-form';

/**
 * Typing a truck and a driver in, during setup.
 *
 * The spec for this step reads "Upload a spreadsheet of trucks and drivers,
 * or type a few rows", and only the first half was ever built. A carrier with
 * five trucks does not have a spreadsheet of them, so the step they met right
 * after naming their company offered them nothing to do but skip it.
 *
 * These are the same two forms the Fleet screens use, not copies of them, so
 * every rule about what a unit number may be and which driver can own a truck
 * is the one rule. The only difference is where they go afterwards: here they
 * clear and stay, because somebody setting up has five more to add.
 */
export function ByHand({ drivers, canInvite }: { drivers: DriverOption[]; canInvite: boolean }) {
  const router = useRouter();
  const again = () => router.refresh();

  return (
    <>
      <Panel label="Add a driver">
        <PanelHeader title="Add a driver" />
        <DriverForm andAnother={again} canInvite={canInvite} />
      </Panel>

      <Panel label="Add a truck">
        <PanelHeader title="Add a truck" />
        <TruckForm drivers={drivers} andAnother={again} />
      </Panel>
    </>
  );
}
