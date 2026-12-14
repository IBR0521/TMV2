import { Breadcrumb, PageHeader, Panel, PanelHeader } from '@/ui';
import { requireSection } from '@/server/guard';
import { listTrailers, listTrucks } from '@/server/services/fleet';
import { getWorkOrder, listSchedules, todayFor } from '@/server/services/maintenance';
import { WorkOrderForm } from '../work-order-form';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Work order' };

/**
 * One work order, new or being finished (CLAUDE.md rule 7: "new" and "edit"
 * share one form). The schedules are passed in so a job can be booked against
 * the thing that came round, which is what lets finishing it roll the schedule
 * forward.
 */
export default async function WorkOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const ctx = await requireSection('fleet');
  const { id } = await searchParams;

  const [trucks, trailers, schedules, today, existing] = await Promise.all([
    listTrucks(ctx),
    listTrailers(ctx),
    listSchedules(ctx),
    todayFor(ctx),
    id === undefined ? Promise.resolve(null) : getWorkOrder(ctx, id),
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
          { label: existing === null ? 'New work order' : `Unit ${existing.unit}` },
        ]}
      />

      <PageHeader
        title={existing === null ? 'New work order' : existing.description}
        subtitle={
          existing === null
            ? 'What the shop is doing, and what it cost once it is done.'
            : `Opened ${dayWords(existing.openedOn)}${existing.vendor === null ? '' : ` · ${existing.vendor}`}`
        }
      />

      <Panel label="Work order">
        <PanelHeader title="Details" />
        <WorkOrderForm
          units={units}
          services={schedules.map((schedule) => ({
            id: schedule.id,
            label: `${schedule.task} · ${schedule.due.label.toLowerCase()}`,
            unitId: schedule.unitId,
          }))}
          today={today}
          existing={
            existing === null
              ? null
              : {
                  id: existing.id,
                  unitId: existing.unitId,
                  scheduleId: existing.scheduleId,
                  description: existing.description,
                  status: existing.status,
                  vendor: existing.vendor,
                  costCents: existing.costCents,
                  odometerMiles: existing.odometerMiles,
                  openedOn: existing.openedOn,
                  completedOn: existing.completedOn,
                  note: existing.note,
                }
          }
        />
      </Panel>
    </>
  );
}
