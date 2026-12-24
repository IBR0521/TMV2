/**
 * How long a truck's location is kept.
 *
 * One number for the worker that deletes and the privacy page that promises,
 * so the two cannot drift apart: for ten days the design said thirty and
 * nothing deleted anything.
 */
export const POSITION_DAYS = 30;

const DAY_MS = 86_400_000;

/** Locations recorded before this moment are deleted. */
export function positionCutoff(now: Date): Date {
  return new Date(now.getTime() - POSITION_DAYS * DAY_MS);
}
