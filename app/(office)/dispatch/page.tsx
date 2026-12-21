import {
  Board,
  BoardRow,
  Button,
  DateRange,
  EmptyState,
  LoadBlock,
  MainColumn,
  Columns,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
} from '@/ui';
import { apptWords } from '@/domain/time';
import { requireSection } from '@/server/guard';
import { addDays, board, BOARD_DAYS } from '@/server/services/board';
import { fleetMap } from '@/server/services/fleet-map';
import { LoadQuickView } from '../loads/quick-view';
import { AssignPanel } from './assign-panel';
import { FleetMapView } from './fleet-map-view';

export const metadata = { title: 'Dispatch' };

/**
 * The dispatch board (docs/spec/screens.md, row 5), assembled from the
 * approved screen in src/ui/previews/DispatchPreview.tsx: the loads waiting
 * for a driver down the side, trucks by day in the middle.
 *
 * Nothing on this screen is stored. A truck is busy on Thursday because a
 * load it is on has a stop on Thursday, and free the rest of the time — there
 * is no schedule table to disagree with the loads.
 *
 * The dashed "suggested" blocks the approved screen shows come with the
 * ranking rule, which is its own step.
 *
 * `?view=map` swaps the week for a map of where each truck's driver app last
 * put it (owner's request, 15 December 2026). Same screen, same quick view:
 * a dispatcher asking "where is 117" should not have to leave Dispatch.
 */
function range(days: { date: string }[]): string {
  const format = (date: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`),
    );

  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  if (first === undefined || last === undefined) return '';
  return `${format(first)} – ${format(last)}`;
}

/** This screen's address with the week and the open load it is showing. */
function address(from: string | null, load: string | null): string {
  const query = new URLSearchParams();
  if (from !== null) query.set('from', from);
  if (load !== null) query.set('load', load);
  const text = query.toString();
  return text === '' ? '/dispatch' : `/dispatch?${text}`;
}

export default async function DispatchPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; load?: string; view?: string; assign?: string }>;
}) {
  const ctx = await requireSection('dispatch');
  const params = await searchParams;

  if (params.view === 'map') {
    const trucks = await fleetMap(ctx);
    const placed = trucks.filter((truck) => truck.place !== null).length;
    const mapAddress = (load: string | null) =>
      load === null ? '/dispatch?view=map' : `/dispatch?view=map&load=${encodeURIComponent(load)}`;

    return (
      <>
        <PageHeader
          title="Dispatch"
          subtitle={`${placed} of ${trucks.length} ${trucks.length === 1 ? 'truck' : 'trucks'} on the map · from the driver app`}
        >
          <Button href="/dispatch">Week board</Button>
          <Button variant="primary" href="/loads/new">
            New load
          </Button>
        </PageHeader>

        <FleetMapView trucks={trucks} openHref={(load) => mapAddress(load)} />

        <LoadQuickView ctx={ctx} loadId={params.load} closeHref={mapAddress(null)} />
      </>
    );
  }

  const data = await board(ctx, { from: params.from });

  const first = data.days[0]?.date ?? null;
  const thisWeek = data.days[0]?.today === true;
  // The week in the address only when it is not the one starting today, so
  // the plain /dispatch link always means "now".
  const week = thisWeek ? null : first;

  const waiting = data.unassigned.map((load) => ({
    id: load.id,
    loadNumber: load.loadNumber,
    rateCents: load.rateCents,
    route: `${load.from ?? '—'} → ${load.to ?? '—'}`,
    meta: [
      load.firstPickupAt === null
        ? 'No pickup time'
        : apptWords(load.firstPickupAt, load.firstPickupZone ?? data.timezone, data.timezone),
      load.totalMiles === null ? null : `${load.totalMiles.toLocaleString('en-US')} mi`,
    ]
      .filter((part): part is string => part !== null)
      .join(' · '),
    suggested: data.suggestedFor[load.id] ?? null,
  }));

  return (
    <>
      <PageHeader
        title="Dispatch"
        subtitle={`${data.trucks.length} ${data.trucks.length === 1 ? 'truck' : 'trucks'} · ${waiting.length} ${waiting.length === 1 ? 'load needs' : 'loads need'} a driver`}
      >
        {thisWeek ? null : <Button href="/dispatch">Today</Button>}
        <Button href="/dispatch?view=map">Map</Button>
        <DateRange
          label={range(data.days)}
          previousHref={first === null ? undefined : address(addDays(first, -BOARD_DAYS), null)}
          nextHref={first === null ? undefined : address(addDays(first, BOARD_DAYS), null)}
        />
        <Button variant="primary" href="/loads/new">
          New load
        </Button>
      </PageHeader>

      <Columns gap="md">
        <SideColumn narrow>
          <Panel label="Needs a driver">
            <PanelHeader title="Needs a driver" count={waiting.length} />
            <AssignPanel
              waiting={waiting}
              drivers={data.drivers}
              trucks={data.trucksForAssigning}
              open={params.assign}
            />
          </Panel>
        </SideColumn>

        <MainColumn>
          <Panel label="Board">
            {data.trucks.length === 0 ? (
              <EmptyState
                title="No active trucks"
                hint="Add a truck in Fleet and it appears here."
                action={<Button href="/fleet/units/new">New truck</Button>}
              />
            ) : (
              <Board days={data.days.map((day) => ({ label: day.label, today: day.today }))}>
                {data.trucks.map((truck) => (
                  <BoardRow
                    key={truck.truckId}
                    days={BOARD_DAYS}
                    unit={truck.unit}
                    // The phone's last word, beside whose phone it is. A
                    // dispatcher asking "where is 117" is really asking "and
                    // how long ago was that true".
                    driver={truck.seen === null ? truck.driver : `${truck.driver} · seen ${truck.seen}`}
                  >
                    {truck.blocks.map((block) => (
                      <LoadBlock
                        key={`${block.kind}-${block.startDay}-${block.loadId ?? 'free'}`}
                        kind={block.kind}
                        startDay={block.startDay}
                        span={block.span}
                        title={block.title}
                        detail={block.detail ?? undefined}
                        href={block.loadId === null ? undefined : address(week, block.loadId)}
                      />
                    ))}
                  </BoardRow>
                ))}
              </Board>
            )}
          </Panel>
        </MainColumn>
      </Columns>

      <LoadQuickView ctx={ctx} loadId={params.load} closeHref={address(week, null)} />
    </>
  );
}
