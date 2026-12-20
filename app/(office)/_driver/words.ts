import { appointmentWords, nextStop, type DriverLoad, type DriverStop } from '@/domain/driver';

/**
 * How the driver's website pages word a load, shared so Today and Loads say
 * the same thing about the same load.
 */

/** "Memphis DC → Dallas Cold Storage", first pickup to last delivery. */
export function laneWords(load: DriverLoad): string {
  const ordered = [...load.stops].sort((a, b) => a.seq - b.seq);
  const from = ordered.find((stop) => stop.type === 'pickup') ?? ordered[0];
  const to = [...ordered].reverse().find((stop) => stop.type === 'delivery') ?? ordered.at(-1);
  const name = (stop: DriverStop | undefined) => stop?.facilityName ?? 'A stop';
  if (from === undefined) return 'No stops yet';
  return from === to ? name(from) : `${name(from)} → ${name(to)}`;
}

/** The first appointment on the load, as the app words one. */
export function firstAppointment(load: DriverLoad, now: Date): string {
  const first = [...load.stops].sort((a, b) => a.seq - b.seq)[0];
  return first === undefined ? 'No appointment given' : appointmentWords(first, now);
}

/** A time the driver made, at the clock of the dock they made it at. */
export function clockWords(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instant));
}

export function statusWords(load: DriverLoad): string {
  if (load.status === 'delivered') return 'Delivered';
  if (load.status === 'in_transit') return 'On the road';
  return nextStop(load)?.arrivedAt === null ? 'Dispatched' : 'At a stop';
}
