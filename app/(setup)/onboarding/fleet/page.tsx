import { redirect } from 'next/navigation';
import { Button, DataTable, EmptyState, FormActions, Panel, PanelHeader } from '@/ui';
import { canInviteRole } from '@/domain/roles';
import { getContext } from '@/server/context';
import { listDrivers, listTrucks } from '@/server/services/fleet';
import { Importer } from '../../../(office)/settings/import/importer';
import { Steps } from '../steps';
import { ByHand } from './by-hand';

export const metadata = { title: 'Your fleet' };

type Line = { key: string; kind: string; name: string };

/**
 * Step three of signup (docs/spec/flows.md): "Upload a spreadsheet of trucks
 * and drivers, or type a few rows."
 *
 * Both halves, now. Only the spreadsheet was ever built, and a carrier with
 * five trucks does not keep a spreadsheet of them — so the first screen after
 * naming their company offered them nothing to do but skip it. The forms come
 * first because typing is the likely path at this size; the importer stays
 * underneath for somebody arriving from software that could export.
 *
 * The importer is the same component the Settings screen uses, and the two
 * forms are the same ones the Fleet screens use. There is one way to add a
 * truck, wherever you are standing when you add it.
 */
export default async function SetupFleetPage() {
  const ctx = await getContext();
  if (ctx === null) redirect('/onboarding');

  const [drivers, trucks] = await Promise.all([listDrivers(ctx), listTrucks(ctx)]);

  const lines: Line[] = [
    ...drivers.map((driver) => ({
      key: `driver:${driver.id}`,
      kind: 'Driver',
      name: driver.name,
    })),
    ...trucks.map((truck) => ({
      key: `truck:${truck.id}`,
      kind: 'Truck',
      name: truck.unitNumber,
    })),
  ];

  return (
    <>
      <Steps
        current="fleet"
        title="Your fleet"
        subtitle="Add your trucks and drivers, import a spreadsheet, or skip and add them later."
      />

      <ByHand
        drivers={drivers.map((driver) => ({ id: driver.id, name: driver.name }))}
        canInvite={canInviteRole(ctx.role, 'driver')}
      />

      <Panel label="Your fleet so far">
        <PanelHeader title="Your fleet so far" count={lines.length} />
        {lines.length === 0 ? (
          <EmptyState
            title="Nothing added yet"
            hint="Add a driver or a truck above, or skip this and do it later from Fleet."
          />
        ) : (
          <DataTable
            columns={[
              { key: 'kind', header: 'Kind', render: (line: Line) => line.kind },
              { key: 'name', header: 'Name', render: (line: Line) => line.name },
            ]}
            rows={lines}
            rowKey={(line: Line) => line.key}
          />
        )}
      </Panel>

      <Importer />

      <Panel>
        <PanelHeader title="Done with the fleet?" />
        <FormActions>
          <Button href="/today">Skip the rest of setup</Button>
          <Button variant="primary" href="/onboarding/customers">
            Next: customers
          </Button>
        </FormActions>
      </Panel>
    </>
  );
}
