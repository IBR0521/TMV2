import { Breadcrumb, PageHeader, Panel, PanelHeader } from '@/ui';
import { requireSection } from '@/server/guard';
import { listTrailers, listTrucks } from '@/server/services/fleet';
import { getSchedule } from '@/server/services/maintenance';
import { ScheduleForm } from '../../schedule-form';

export const metadata = { title: 'Service schedule' };

/** One service schedule, new or being changed. */
export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const ctx = await requireSection('fleet');
  const { id } = await searchParams;

  const [trucks, trailers, existing] = await Promise.all([
    listTrucks(ctx),
    listTrailers(ctx),
    id === undefined ? Promise.resolve(null) : getSchedule(ctx, id),
  ]);

  const units = [
    ...trucks.map((truck) => ({
      id: truck.id,
      label: `Unit ${truck.unitNumber}`,
      kind: 'truck' as const,
      odometer: truck.odometerMiles ?? null,
    })),
    ...trailers.map((trailer) => ({
      id: trailer.id,
      label: `Trailer ${trailer.unitNumber}`,
      kind: 'trailer' as const,
      odometer: null,
    })),
  ];

  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Maintenance', href: '/fleet/maintenance' },
          { label: existing === null ? 'New schedule' : existing.task },
        ]}
      />

      <PageHeader
        title={existing === null ? 'New service schedule' : existing.task}
        subtitle={
          existing === null
            ? 'How often a service comes round, and when it was last done.'
            : `Unit ${existing.unit} · ${existing.due.label.toLowerCase()}`
        }
      />

      <Panel label="Schedule">
        <PanelHeader title="Details" />
        <ScheduleForm
          units={units}
          existing={
            existing === null
              ? null
              : {
                  id: existing.id,
                  unitId: existing.unitId,
                  task: existing.task,
                  intervalMiles: existing.intervalMiles,
                  intervalDays: existing.intervalDays,
                  lastDoneOn: existing.lastDoneOn,
                  lastDoneOdometer: existing.lastDoneOdometer,
                }
          }
        />
      </Panel>
    </>
  );
}
