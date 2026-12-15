import { EmptyState, MainColumn, MapView, Panel, PanelHeader, SideColumn, SplitRow, Columns, type MapPoint } from '@/ui';
import type { TruckOnMap } from '@/server/services/fleet-map';
import { RefreshEvery } from './refresh-every';

/**
 * Dispatch's second view: every truck where its driver's phone last put it.
 *
 * The list beside the map is the same trucks in words, including the ones no
 * phone has placed yet — a truck missing from a map is easy not to notice,
 * and "no location yet" is itself worth knowing (the driver has not opened
 * the app, or said no to location).
 */
export function FleetMapView({
  trucks,
  openHref,
}: {
  trucks: TruckOnMap[];
  /** Where clicking a truck on a load goes: the load's quick view. */
  openHref: (loadId: string) => string;
}) {
  const points: MapPoint[] = trucks.flatMap((truck) => {
    if (truck.place === null) return [];
    return [
      {
        id: truck.truckId,
        lat: truck.place.lat,
        lng: truck.place.lng,
        label: truck.driver === null ? truck.unit : `${truck.unit} · ${truck.driver}`,
        detail: [
          `Seen ${truck.place.seen}`,
          truck.load === null
            ? 'No load running'
            : `#${truck.load.number}${truck.load.going === null ? '' : ` to ${truck.load.going}`}`,
        ].join(' · '),
        muted: !truck.place.fresh,
        href: truck.load === null ? undefined : openHref(truck.load.id),
      },
    ];
  });

  const placed = points.length;

  return (
    <Columns gap="md">
      <SideColumn narrow>
        <Panel label="Trucks">
          <PanelHeader title="Trucks" count={trucks.length} />
          {trucks.length === 0 ? (
            <EmptyState title="No active trucks" hint="Add a truck in Fleet and it appears here." />
          ) : (
            trucks.map((truck) => {
              const quiet = truck.place === null || !truck.place.fresh;
              const job =
                truck.load === null
                  ? null
                  : `#${truck.load.number}${truck.load.going === null ? '' : ` to ${truck.load.going}`}`;
              // Orange only when it matters, and in words: a truck on a load
              // whose phone has gone quiet. A parked truck being quiet is normal.
              const silent = job !== null && quiet;

              return (
                <SplitRow
                  key={truck.truckId}
                  title={truck.driver === null ? truck.unit : `${truck.unit} · ${truck.driver}`}
                  subtitle={truck.place === null ? 'No location yet' : `Seen ${truck.place.seen}`}
                  value={silent ? 'No recent location' : job ?? 'No load'}
                  valueSub={silent ? job ?? undefined : undefined}
                  tone={silent ? 'warning' : 'default'}
                />
              );
            })
          )}
        </Panel>
      </SideColumn>

      <MainColumn>
        <Panel label="Map">
          <PanelHeader title="Where the trucks are" count={placed} />
          <div className="px-5 pb-5">
            <MapView label="Where the trucks are" points={points} size="lg" />
          </div>
        </Panel>
      </MainColumn>

      <RefreshEvery seconds={60} />
    </Columns>
  );
}
