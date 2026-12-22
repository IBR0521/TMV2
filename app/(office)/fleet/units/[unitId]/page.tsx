import { notFound } from 'next/navigation';
import {
  Amount,
  Breadcrumb,
  Columns,
  MainColumn,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  SplitRow,
  StatusChip,
} from '@/ui';
import { unitStatusLabel } from '@/domain/fleet';
import { workOrderStatusLabel } from '@/domain/maintenance';
import { requireSection } from '@/server/guard';
import { truckCosts } from '@/server/services/costs';
import { getTrailer, getTruck, listCompliance, listDrivers } from '@/server/services/fleet';
import { listSchedules, listWorkOrders } from '@/server/services/maintenance';
import { Button, EmptyState, ListRow, TextLink } from '@/ui';
import { CompliancePanel, type PaperworkRow } from '../../compliance-panel';
import { TrailerForm, TruckForm } from '../unit-form';

import { ArchiveButton } from '../../../_archive/archive-button';
import { dayWords } from '@/domain/time';

export const metadata = { title: 'Unit' };

/**
 * The unit page (docs/spec/screens.md, row 15): "Documents, service
 * schedule, work orders, cost per mile" — all four, as of phase 8a.
 *
 * The maintenance panels show only this unit's rows, read through the same
 * service the Maintenance screen uses, so the two can never disagree about
 * whether an oil change is due.
 *
 * One route serves trucks and trailers: an id is looked up in both tables,
 * which keeps the URL in the list simple and means a bookmark never has to say
 * which kind of unit it was.
 */
export default async function UnitPage({ params }: { params: Promise<{ unitId: string }> }) {
  const ctx = await requireSection('fleet');
  const { unitId } = await params;

  const [truck, trailer] = await Promise.all([getTruck(ctx, unitId), getTrailer(ctx, unitId)]);
  if (truck === null && trailer === null) notFound();

  const isTruck = truck !== null;
  const subject = isTruck ? 'truck' : 'trailer';
  const unitNumber = isTruck ? truck.unitNumber : (trailer?.unitNumber ?? '');
  const status = isTruck ? truck.status : (trailer?.status ?? 'active');
  const paperwork = isTruck ? truck.paperwork : (trailer?.paperwork ?? null);

  // Ninety days, the same window the Costs screen uses.
  const since = new Date(new Date().getTime() - 90 * 86_400_000).toISOString().slice(0, 10);

  const [documents, drivers, costs, schedules, orders] = await Promise.all([
    listCompliance(ctx, subject, unitId),
    isTruck ? listDrivers(ctx) : Promise.resolve([]),
    isTruck ? truckCosts(ctx, since) : Promise.resolve([]),
    listSchedules(ctx),
    listWorkOrders(ctx, 'all'),
  ]);

  const due = schedules.filter((row) => row.unitId === unitId);
  const shop = orders.filter((row) => row.unitId === unitId).slice(0, 8);

  const cost = costs.find((row) => row.truckId === unitId) ?? null;

  const rows: PaperworkRow[] = documents.map((document) => ({
    id: document.id,
    kind: document.kind,
    expiresOn: document.expiresOn,
    label: document.expiry === null || document.expiry.state === 'ok' ? null : document.expiry.label,
    tone: document.expiry !== null && document.expiry.state !== 'ok' ? 'warning' : 'idle',
    note: document.note,
    fileId: document.fileId,
  }));

  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Trucks and trailers', href: '/fleet/units' },
          { label: `${isTruck ? 'Truck' : 'Trailer'} ${unitNumber}` },
        ]}
      />

      <PageHeader
        title={`${isTruck ? 'Truck' : 'Trailer'} ${unitNumber}`}
        status={
          paperwork === null || paperwork.tone === 'idle' ? (
            <StatusChip tone={status === 'active' ? 'idle' : 'warning'}>
              {unitStatusLabel(status)}
            </StatusChip>
          ) : (
            <StatusChip tone="warning" dot>
              {paperwork.label}
            </StatusChip>
          )
        }
      >
        <ArchiveButton kind={subject} id={unitId} name={`${isTruck ? 'truck' : 'trailer'} ${unitNumber}`} back="/fleet/units" />
      </PageHeader>

      <Columns>
        <MainColumn>
          <Panel label="Details">
            <PanelHeader title="Details" />
            {isTruck ? (
              <TruckForm
                truck={truck}
                drivers={drivers.map((driver) => ({ id: driver.id, name: driver.name }))}
              />
            ) : trailer === null ? null : (
              <TrailerForm trailer={trailer} />
            )}
          </Panel>
        </MainColumn>

        <SideColumn>
          {cost === null ? null : (
            <Panel label="What it costs to run">
              <PanelHeader title="What it costs to run" />
              <SplitRow
                title="Cost a mile"
                subtitle="The last ninety days"
                value={cost.centsPerMile === null ? '—' : <Amount cents={cost.centsPerMile} />}
                valueSub={cost.miles === 0 ? 'No delivered miles' : `${cost.miles.toLocaleString()} miles`}
              />
              <SplitRow
                title="Driver pay"
                subtitle="On the loads it delivered"
                value={<Amount cents={cost.driverCents} />}
              />
              <SplitRow title="Fuel" subtitle="Card and receipts" value={<Amount cents={cost.fuelCents} />} />
              <SplitRow
                title="Everything else"
                subtitle="Tolls, repairs, permits"
                value={<Amount cents={cost.otherCents} />}
              />
              <SplitRow
                title="In all"
                subtitle="Ninety days"
                value={<Amount cents={cost.totalCents} />}
              />
            </Panel>
          )}

          <Panel label="Paperwork">
            <PanelHeader title="Paperwork" count={rows.length} />
            <CompliancePanel subject={subject} subjectId={unitId} documents={rows} />
          </Panel>

          <Panel label="Service schedule">
            <PanelHeader
              title="Service schedule"
              count={due.length}
              action={{ label: 'Add a schedule', href: '/fleet/maintenance/schedules/new' }}
            />
            {due.length === 0 ? (
              <EmptyState
                title="Nothing scheduled"
                hint="Say how often this unit needs servicing and it shows here, and on Today when it comes round."
                action={<Button href="/fleet/maintenance/schedules/new">Add a schedule</Button>}
              />
            ) : (
              due.map((schedule) => (
                <ListRow
                  key={schedule.id}
                  label={schedule.due.label}
                  title={
                    <TextLink href={`/fleet/maintenance/schedules/new?id=${schedule.id}`}>
                      {schedule.task}
                    </TextLink>
                  }
                />
              ))
            )}
          </Panel>

          <Panel label="Work orders">
            <PanelHeader title="Work orders" count={shop.length} />
            {shop.length === 0 ? (
              <EmptyState
                title="Never been in the shop"
                hint="What the shop did, and what it cost, shows here once a work order is finished."
              />
            ) : (
              shop.map((order) => (
                <SplitRow
                  key={order.id}
                  title={
                    <TextLink href={`/fleet/maintenance/new?id=${order.id}`}>
                      {order.description}
                    </TextLink>
                  }
                  subtitle={`${dayWords(order.completedOn ?? order.openedOn)} · ${workOrderStatusLabel(order.status)}`}
                  value={order.costCents === 0 ? '—' : <Amount cents={order.costCents} />}
                />
              ))
            )}
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
