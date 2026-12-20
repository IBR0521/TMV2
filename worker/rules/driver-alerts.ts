import type { Rule } from './types';

/**
 * The two things a driver should hear about without looking.
 *
 * docs/build-plan.md, phase 4 step 9: Web Push "for a new load, a retake
 * request and a changed appointment". The retake lives with the photograph
 * rules, where the verdict is; these two are the load itself.
 *
 * Both say where and when in the body, because a notification a driver has to
 * open the app to understand is a notification that interrupted them twice.
 */
/** "2026-12-01T08:00" -> "08:00 on Dec 1", in the time at that dock. */
function clockOn(wall: string): string {
  const [date, clock] = wall.split('T');
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return `${clock} on ${day}`;
}

function whereAndWhen(
  stop: { name: string | null; apptStart: string | null; apptEnd?: string | null } | null,
): string {
  if (stop === null) return 'No stops on it yet.';

  const where = stop.name ?? 'the first stop';
  const end = stop.apptEnd ?? null;
  if (stop.apptStart === null && end === null) return `${where}, no appointment given.`;
  // The deadline is the time a driver must not miss, so it is said outright.
  if (stop.apptStart === null && end !== null) return `${where}, by ${clockOn(end)}.`;
  if (end === null || stop.apptStart === null) return `${where}, ${clockOn(stop.apptStart!)}.`;
  if (end.slice(11, 16) === '23:59' && stop.apptStart.slice(11, 16) === '00:00') {
    return `${where}, any time on ${clockOn(stop.apptStart).replace(/^00:00 on /, '')}.`;
  }
  return `${where}, ${clockOn(stop.apptStart)}, deadline ${clockOn(end)}.`;
}

export const loadDispatchedAlertRule: Rule = {
  key: 'load.dispatched.tell_driver',
  needs: 'driver_alert_load',
  handle: (_event, facts) => {
    const alert = facts?.alert ?? null;
    if (alert?.driverId == null || alert.loadId === null) return [];

    return [
      {
        kind: 'notify',
        driverId: alert.driverId,
        title: `New load #${alert.loadNumber ?? ''}`.trim(),
        body: whereAndWhen(alert.stop),
        href: '/d',
        // One notification per load: dispatching, unassigning and
        // dispatching again should leave one on the phone, not three.
        tag: `load:${alert.loadId}`,
      },
    ];
  },
};

/**
 * An appointment moved.
 *
 * Only for a load somebody is actually driving. The office moves appointments
 * on loads that are still being planned all day long, and a driver who has
 * not been given the load yet does not need to know.
 */
export const stopRescheduledAlertRule: Rule = {
  key: 'stop.rescheduled.tell_driver',
  needs: 'driver_alert_stop',
  handle: (_event, facts) => {
    const alert = facts?.alert ?? null;
    if (alert?.driverId == null || alert.loadId === null) return [];
    if (alert.loadStatus !== 'dispatched' && alert.loadStatus !== 'in_transit') return [];

    return [
      {
        kind: 'notify',
        driverId: alert.driverId,
        title: `#${alert.loadNumber ?? ''} has a new time`.trim(),
        body: whereAndWhen(alert.stop),
        href: '/d',
        // The latest time replaces the one before it. A broker who moves an
        // appointment three times should leave one notification, with the
        // time that is true.
        tag: `stop:${alert.loadId}:${alert.stop?.seq ?? 0}`,
      },
    ];
  },
};
