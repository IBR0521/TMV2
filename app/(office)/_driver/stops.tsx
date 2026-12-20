import { StopItem } from '@/ui';
import { appointmentWords, nextStop, type DriverLoad } from '@/domain/driver';
import { clockWords } from './words';

/**
 * A load's stops, in order, on a driver's website page: where, when, and what
 * they recorded there. The kit's StopItem, the row the office load page uses.
 */
export function DriverStops({ load, now }: { load: DriverLoad; now: Date }) {
  const current = nextStop(load);

  return (
    <>
      {[...load.stops]
        .sort((a, b) => a.seq - b.seq)
        .map((stop, index) => {
          const done = stop.departedAt !== null;
          const made = [
            stop.arrivedAt === null ? null : `Arrived ${clockWords(stop.arrivedAt, stop.timezone)}`,
            stop.departedAt === null ? null : `Left ${clockWords(stop.departedAt, stop.timezone)}`,
          ].filter((part) => part !== null);
          const detail = [
            stop.address,
            stop.reference === null ? null : `Ref ${stop.reference}`,
            made.length === 0 ? null : made.join(' · '),
            stop.notes,
          ].filter((part) => part !== null && part !== '');

          return (
            <StopItem
              key={stop.id}
              number={index + 1}
              state={done ? 'done' : stop.id === current?.id ? 'current' : 'upcoming'}
              label={`${stop.type === 'pickup' ? 'Pickup' : 'Delivery'} · ${appointmentWords(stop, now)}`}
              title={stop.facilityName ?? 'Stop with no dock named'}
              detail={detail.length === 0 ? undefined : detail.join(' · ')}
            />
          );
        })}
    </>
  );
}
