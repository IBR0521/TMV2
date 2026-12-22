import { notFound } from 'next/navigation';
import {
  Amount,
  AmountRow,
  Breadcrumb,
  Cell,
  CellGroup,
  CellLabel,
  Columns,
  EmptyState,
  MainColumn,
  Panel,
  PanelHeader,
  SideColumn,
  StatusChip,
  StepTrack,
  Tabs,
  Timeline,
} from '@/ui';
import { chargeKindLabel, loadStatusLabel, nextMove } from '@/domain/load';
import { appointmentLabel, shortDay, wallClockOf, zoneMark } from '@/domain/time';
import { stopWarning } from '@/domain/deadline';
import { driverOnPage, requireSection } from '@/server/guard';
import { DriverLoad } from './driver-load';
import { getCompany } from '@/server/services/companies';
import { listFacilities } from '@/server/services/facilities';
import { getLoad, listCheckCalls, timeline, type StopRow } from '@/server/services/loads';
import { listCustomers } from '@/server/services/customers';
import { journeys } from '@/server/services/journey';
import { LoadHeader } from './load-header';
import { Charges } from './charges';
import { LoadDetails } from './details';
import { Money } from './money';
import { CheckCalls, type CheckCallView } from './check-calls';
import { Stops, type StopView } from './stops';
import { refusedReadingFor } from '@/server/services/rate-con';
import { WhatItRead } from '../new/what-it-read';
import { UseTheReading } from './use-the-reading';
import { Paperwork, type PaperView } from './paperwork';
import { loadPapers, type LoadPaperKind } from '@/server/services/documents';
import { getInvoicingSettings } from '@/server/services/invoicing-settings';
import { paperworkBlock } from '@/domain/paperwork';

const PAPER_LABELS: Record<LoadPaperKind, string> = {
  pod: 'POD',
  bol: 'BOL',
  rate_con: 'Rate con',
  lumper: 'Lumper receipt',
  receipt: 'Receipt',
};

export const metadata = { title: 'Load' };

/**
 * The load page (docs/spec/screens.md, row 4), assembled from the approved
 * screen in src/ui/previews/LoadPreview.tsx: breadcrumb, header with a status
 * chip and one primary button, tabs, then the stops and the money beside a
 * timeline.
 *
 * Two of the approved tabs are not here yet. Documents arrives with phase 3b,
 * check calls with their own step. A tab that leads nowhere is worse than a
 * tab that is not there, so they appear when they do something.
 */
function when(iso: string | null, timezone: string): string {
  if (iso === null) return 'No appointment';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: timezone,
  }).format(new Date(iso));
}

function stopState(stop: StopRow, stops: StopRow[]): 'done' | 'current' | 'upcoming' {
  if (stop.departedAt !== null) return 'done';
  if (stop.arrivedAt !== null) return 'current';
  // The first stop nobody has left yet is the one the truck is heading for.
  const firstOpen = stops.find((other) => other.departedAt === null);
  return firstOpen?.id === stop.id ? 'current' : 'upcoming';
}

/** A time at the dock, marked with its zone when the office's clock reads otherwise. */
function atTheDock(iso: string, stop: StopRow, officeZone: string): string {
  return `${when(iso, stop.timezone)}${zoneMark(iso, stop.timezone, officeZone)}`;
}

function stopDetail(stop: StopRow, officeZone: string): string {
  const parts = [
    stop.arrivedAt === null ? null : `Arrived ${atTheDock(stop.arrivedAt, stop, officeZone)}`,
    stop.departedAt === null ? null : `Left ${atTheDock(stop.departedAt, stop, officeZone)}`,
    stop.reference === null ? null : `Ref ${stop.reference}`,
    stop.notes,
  ].filter((part): part is string => part !== null && part !== '');

  return parts.join(' · ');
}

export default async function LoadPage({
  params,
  searchParams,
}: {
  params: Promise<{ loadId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const driver = await driverOnPage();
  if (driver !== null) {
    return <DriverLoad ctx={driver} loadId={(await params).loadId} now={new Date()} />;
  }

  const ctx = await requireSection('loads');
  const { loadId } = await params;
  const { tab } = await searchParams;

  const [detail, customers] = await Promise.all([getLoad(ctx, loadId), listCustomers(ctx)]);
  if (detail === null) notFound();

  const { load, stops, charges } = detail;

  /*
   * A reading that was refused, while the stops it named are still missing.
   *
   * Somebody here is adding seven docks by hand, off a document a model
   * already read correctly. Showing it beside the empty panel is the whole
   * difference between retyping and copying. It goes away as soon as the
   * stops exist, because then it is clutter over work already done.
   */
  const reading = stops.length === 0 ? await refusedReadingFor(ctx, loadId) : null;

  const [history, facilities, calls, company, progress, papers, invoicing] = await Promise.all([
    timeline(ctx, loadId),
    listFacilities(ctx),
    listCheckCalls(ctx, loadId),
    getCompany(ctx),
    journeys(ctx, [{ id: load.id, status: load.status, createdAt: load.createdAt }]),
    loadPapers(ctx, loadId),
    getInvoicingSettings(ctx),
  ]);

  /*
   * The whole job on one line: the trip, then the invoice, the customer's
   * payment and the driver's pay, each read from where it lives. A cancelled
   * load has no line; its chip says all there is.
   */
  const journey = progress.get(load.id);
  const track =
    journey === undefined || journey.cancelled
      ? null
      : journey.steps.map((step) => ({
          label: step.label,
          state: step.state,
          detail: step.state === 'done' ? (step.on === null ? null : shortDay(step.on)) : step.note,
        }));

  /**
   * A check call and a timeline entry are things that happened, not
   * appointments, so they read in the carrier's own clock rather than a
   * dock's. They used to read in no clock at all, which meant the server's.
   */
  const office = (iso: string): string =>
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: company.timezone,
    }).format(new Date(iso));

  // A delivered or cancelled load is a record, not a plan: its stops stay as
  // they were run.
  const canEdit = load.status !== 'delivered' && load.status !== 'cancelled';
  /*
   * The details, unlike the stops, were editable on a delivered load through
   * the page this replaces — it checked the role and never the status. Keeping
   * that: a note or a corrected reference on a finished load is ordinary work.
   */
  const canEditDetails = ctx.role === 'owner' || ctx.role === 'dispatcher';

  const stopViews: StopView[] = stops.map((stop) => ({
    id: stop.id,
    seq: stop.seq,
    type: stop.type,
    facilityId: stop.facilityId,
    facilityName: stop.facilityName,
    apptStart: stop.apptStart,
    timezone: stop.timezone,
    arrivedAt: stop.arrivedAt,
    departedAt: stop.departedAt,
    arrivedWall: stop.arrivedAt === null ? '' : wallClockOf(stop.arrivedAt, stop.timezone) ?? '',
    departedWall:
      stop.departedAt === null ? '' : wallClockOf(stop.departedAt, stop.timezone) ?? '',
    apptStartWall: stop.apptStart === null ? '' : wallClockOf(stop.apptStart, stop.timezone) ?? '',
    apptEndWall: stop.apptEnd === null ? '' : wallClockOf(stop.apptEnd, stop.timezone) ?? '',
    // "Now" at the dock, not wherever the dispatcher is sitting.
    nowWall: wallClockOf(new Date().toISOString(), stop.timezone) ?? '',
    reference: stop.reference,
    notes: stop.notes,
    state: stopState(stop, stops),
    label: `${stop.type === 'pickup' ? 'Pickup' : 'Delivery'} · ${appointmentLabel(stop.apptStart, stop.apptEnd, stop.timezone)}${
      stop.apptStart ?? stop.apptEnd ? zoneMark((stop.apptStart ?? stop.apptEnd) as string, stop.timezone, company.timezone) : ''
    }`,
    detail: stopDetail(stop, company.timezone),
    warning: stopWarning(load.outlook, stop, stop.timezone),
  }));

  const move = nextMove(load.status, load.driverName !== null && load.driverName !== '');

  /*
   * What the invoice will be waiting on, by the same rule the invoice screen
   * uses. Only once the load is delivered: before that a missing POD is just
   * a load still on the road.
   */
  const paperShort =
    load.status === 'delivered'
      ? paperworkBlock(invoicing.requires, [{ loadNumber: load.loadNumber, papers }])
      : null;

  const paperViews: PaperView[] = papers.map((paper) => ({
    id: paper.id,
    label: PAPER_LABELS[paper.kind],
    title: `${paper.fromOffice ? 'Added by the office' : 'From the driver'} · ${office(paper.addedAt)}`,
    fileId: paper.fileId,
    problem: paper.problem,
  }));

  const lane =
    load.from === null && load.to === null
      ? 'No stops yet'
      : `${load.from ?? '—'} → ${load.to ?? '—'}`;

  const subtitle = [
    load.customerName,
    load.brokerRef === null ? null : `Ref ${load.brokerRef}`,
    load.driverName,
    load.truckUnit === null ? null : `Unit ${load.truckUnit}`,
    load.totalMiles === null ? null : `${load.totalMiles.toLocaleString('en-US')} mi`,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');

  const showing =
    tab === 'charges' ? 'charges' : tab === 'calls' ? 'calls' : 'overview';

  const callViews: CheckCallView[] = calls.map((call) => ({
    id: call.id,
    at: call.at,
    shown: office(call.at),
    location: call.location,
    note: call.note,
  }));

  // Now on the carrier's clock, the one the timeline reads in, not the
  // server's: on the live site the server runs on UTC.
  const nowLocal = (wallClockOf(new Date().toISOString(), company.timezone) ?? '').slice(0, 16);

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Loads', href: '/loads' }, { label: `#${load.loadNumber}` }]}
      />

      <LoadHeader
        loadId={load.id}
        title={`#${load.loadNumber} · ${lane}`}
        subtitle={subtitle === '' ? 'Nothing on it yet' : subtitle}
        status={
          load.status === 'cancelled' ? (
            <StatusChip tone="warning">Cancelled</StatusChip>
          ) : (
            <StatusChip tone={load.status === 'delivered' ? 'idle' : 'normal'}>
              {loadStatusLabel(load.status)}
            </StatusChip>
          )
        }
        next={
          move === null
            ? null
            : move.kind === 'assign'
              ? { href: `/dispatch?assign=${load.id}`, label: move.label }
              : { to: move.to, label: move.label }
        }
      />

      {track === null ? null : (
        <Panel label="Progress">
          <StepTrack steps={track} label={`Load #${load.loadNumber} progress`} />
        </Panel>
      )}

      <Tabs
        items={[
          { label: 'Overview', href: `/loads/${load.id}`, active: showing === 'overview' },
          {
            label: 'Charges',
            href: `/loads/${load.id}?tab=charges`,
            active: showing === 'charges',
            count: charges.length,
          },
          {
            label: 'Check calls',
            href: `/loads/${load.id}?tab=calls`,
            active: showing === 'calls',
            count: calls.length,
          },
        ]}
      />

      {showing === 'charges' ? (
        <Charges loadId={load.id} charges={charges} rateCents={load.rateCents} />
      ) : showing === 'calls' ? (
        <CheckCalls loadId={load.id} calls={callViews} nowLocal={nowLocal} canAdd={canEdit} />
      ) : (
        <Columns gap="md">
          <MainColumn>
            <Panel label="Stops">
              <PanelHeader title="Stops" count={stops.length} />
              <Stops
                loadId={load.id}
                stops={stopViews}
                facilities={facilities.map((facility) => ({
                  id: facility.id,
                  name: facility.name,
                }))}
                canEdit={canEdit}
              />
            </Panel>

            {reading === null ? null : (
              <WhatItRead
                reading={reading}
                footer={
                  canEdit && reading.stops.length > 0 ? (
                    <UseTheReading loadId={load.id} stops={reading.stops.length} />
                  ) : null
                }
              />
            )}

            <Paperwork
              loadId={load.id}
              papers={paperViews}
              missing={paperShort === null ? null : paperShort.replace(/^Missing /, '')}
            />

            <Money
              loadId={load.id}
              charges={charges}
              rateCents={load.rateCents}
              totalMiles={load.totalMiles}
              estimate={load.estimate}
              canEdit={canEdit}
            />

            {/* What the load is: read first, Edit to change it, like Money.
                Everyone who can open the load can read it; only owner and
                dispatch get the Edit button. */}
            <LoadDetails
              canEdit={canEditDetails}
              customerName={load.customerName}
              load={{
                id: load.id,
                customerId: load.customerId,
                brokerRef: load.brokerRef,
                totalMiles: load.totalMiles,
                emptyMiles: load.emptyMiles,
                notes: load.notes,
              }}
              customers={customers.map((customer) => ({
                id: customer.id,
                name: customer.name,
              }))}
            />
          </MainColumn>

          <SideColumn>
            <Panel label="Timeline">
              <PanelHeader title="Timeline" />
              {history.length === 0 ? (
                <EmptyState title="Nothing has happened yet" />
              ) : (
                <Timeline
                  items={history.map((entry) => ({
                    time: office(entry.at),
                    text: entry.what,
                  }))}
                />
              )}
            </Panel>
          </SideColumn>
        </Columns>
      )}
    </>
  );
}
