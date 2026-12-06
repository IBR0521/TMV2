/**
 * The only place the server asks what day it is.
 *
 * src/domain takes dates as arguments and never reads a clock, so that its
 * tests state a date and get one answer. The services are where the clock
 * lives, and it is read in the carrier's own time zone: a medical card that
 * expires on the 30th expires on the 30th at their office, not in UTC.
 */

/** Today as YYYY-MM-DD in the given IANA zone. */
export function todayInZone(timezone: string): string {
  // en-CA formats as YYYY-MM-DD, which is what a date column wants.
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    // An unknown zone should not take a screen down; UTC is close enough to
    // show a chip, and the zone is validated where it is entered.
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * The calendar day an instant falls on, in a given zone.
 *
 * A load delivered at 8pm in Los Angeles on Sunday belongs to that week, not
 * to Monday's, however UTC writes it down. Settlement periods are dates in
 * the carrier's own zone, so every timestamp compared against one goes
 * through here first.
 */
export function localDateOf(instant: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(instant));
  } catch {
    return instant.slice(0, 10);
  }
}

/**
 * The hour of the day, 0 to 23, in a given zone.
 *
 * For jobs that should land at a civilised hour wherever the carrier is: the
 * Monday digest runs every hour and sends each carrier theirs once the
 * morning has started where they are.
 */
export function hourInZone(timezone: string): number {
  try {
    const hour = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hour12: false,
    }).format(new Date());

    // en-GB gives "24" for midnight in some runtimes.
    return Number(hour) % 24;
  } catch {
    return new Date().getUTCHours();
  }
}

/** The day of the week in a zone: 0 is Sunday, as Postgres and JS both count. */
export function weekdayInZone(timezone: string): number {
  const date = todayInZone(timezone);
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
