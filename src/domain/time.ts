/**
 * Wall-clock times and the instants they mean.
 *
 * Pure: no database, no network, no clock of its own.
 *
 * An appointment is typed as a wall-clock time — "2026-11-30T08:00" — and it
 * means eight in the morning *at the dock*. Three zones are in play and only
 * one of them is right:
 *
 *   * the browser's, which is wherever the dispatcher happens to be;
 *   * the server's, which is wherever it is hosted;
 *   * the facility's, which is the one the appointment is actually in.
 *
 * `new Date("2026-11-30T08:00")` reads the string in whichever zone the
 * machine is set to, so a server in Tashkent turned a Memphis 08:00 into
 * 21:00 the previous day. That is the bug this module exists to make
 * impossible: the zone is always named, and the conversion is tested.
 */

/** How far the zone is from UTC, in minutes, at that moment. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);

  const get = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');

  const asIfUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );

  return (asIfUtc - at.getTime()) / 60_000;
}

const WALL_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/**
 * The instant a wall-clock time means in a given zone, as an ISO string.
 *
 * Returns null for anything that is not a wall-clock time, so a bad value
 * becomes a refusal rather than a wrong appointment.
 *
 * The offset is applied twice. The first pass uses the offset at the wrong
 * instant, which is only ever wrong across a daylight-saving boundary; the
 * second pass uses the offset at the answer and settles it.
 */
export function instantFromWallClock(wallClock: string, timeZone: string): string | null {
  const text = wallClock.trim();
  if (!WALL_CLOCK.test(text)) return null;

  const naive = Date.parse(`${text.length === 16 ? `${text}:00` : text}Z`);
  if (Number.isNaN(naive)) return null;

  let guess = new Date(naive - offsetMinutes(new Date(naive), timeZone) * 60_000);
  guess = new Date(naive - offsetMinutes(guess, timeZone) * 60_000);

  return guess.toISOString();
}

/**
 * The other direction: what a clock on the wall of that facility would read.
 * Useful for putting an existing appointment back into a form.
 */
export function wallClockOf(instant: string, timeZone: string): string | null {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);

  const get = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? '00';

  // en-CA gives 24-hour time, but midnight comes back as "24" in some engines.
  const hour = get('hour') === '24' ? '00' : get('hour');

  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/**
 * An appointment as a dispatcher should read it: the clock on the wall of the
 * dock, and whose clock it is whenever that is not their own.
 *
 * The dispatch board used to format this with no zone named at all, which
 * meant the server's — UTC in production. A 08:00 appointment in Memphis
 * appeared as 14:00, on the one screen where somebody decides whether a truck
 * can make it. The board's day columns were already worked out in the
 * carrier's zone, so the time and the column it sat in disagreed.
 *
 * The marker is added by comparing what the two clocks actually read at that
 * instant rather than by comparing the names of the zones. Two names for one
 * zone (America/New_York and US/Eastern) read the same and get no marker;
 * two zones that happen to agree today because one of them has not changed
 * for daylight saving yet also read the same, and a marker then would be
 * noise. What is being asked is "would this mislead them", and the honest way
 * to answer it is to render both and look.
 *
 * A zone the database should never have held would make Intl throw and take
 * the whole board down with it, so a bad one falls back to the office's.
 */
export function apptWords(
  instant: string,
  zone: string,
  officeZone: string,
  /**
   * "Mon 08:00" for the dispatch board, whose columns are already days, or
   * "Dec 14 08:00" for a list that can run further than a week.
   */
  style: 'weekday' | 'date' = 'weekday',
): string {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return '';

  const shape =
    style === 'weekday'
      ? ({ weekday: 'short' } as const)
      : ({ month: 'short', day: 'numeric' } as const);

  // hourCycle rather than hour12: false, which some engines have read as h24
  // and rendered midnight as "24:00".
  const clock = (timeZone: string): string =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      ...shape,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(at);

  let dock: string;
  let dockZone = zone;
  try {
    dock = clock(zone);
  } catch {
    dockZone = officeZone;
    dock = clock(officeZone);
  }

  if (dock === clock(officeZone)) return dock;

  const named = new Intl.DateTimeFormat('en-US', { timeZone: dockZone, timeZoneName: 'short' })
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')?.value;

  return named === undefined ? dock : `${dock} ${named}`;
}

/**
 * " EST" when the dock's clock reads differently from the office's at that
 * instant, else "". For a time written in the facility's zone next to times
 * written in the office's: the load page showed a pickup "Arrived 10:06"
 * beside a timeline saying 09:06 for the same moment, with nothing to say
 * which clock either was. Same test as apptWords: render both and look.
 */
export function zoneMark(instant: string, zone: string, officeZone: string): string {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return '';

  const read = (timeZone: string): string | null => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(at);
    } catch {
      return null;
    }
  };

  const dock = read(zone);
  if (dock === null || dock === read(officeZone)) return '';

  const named = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')?.value;

  return named === undefined ? '' : ` ${named}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * A calendar date, the way the rest of the app writes one: "Dec 17, 2026".
 *
 * For dates that are only a day — an expiry, a due date — not an instant, so
 * no time zone applies and none is involved: "2026-12-17" is read as the
 * three numbers it is. Anything that is not a valid YYYY-MM-DD comes back
 * unchanged rather than as "Invalid Date", so a bad value is visible, not
 * hidden.
 */
export function dayWords(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (match === null) return isoDate;
  const [, year, month, day] = match;
  const name = MONTHS[Number(month) - 1];
  const dayNumber = Number(day);
  if (name === undefined || dayNumber < 1 || dayNumber > 31) return isoDate;
  return `${name} ${dayNumber}, ${year}`;
}

/**
 * A day with no year, for where the year is plain from context (a step on a
 * load's progress line): "Dec 3". Same rules as dayWords.
 */
export function shortDay(isoDate: string): string {
  const words = dayWords(isoDate);
  return words === isoDate ? isoDate : words.slice(0, words.lastIndexOf(','));
}

/**
 * A stop's appointment in words, at the dock: "Dec 18, 09:00", a window
 * "Dec 22, 08:00–17:00", a deadline alone "By Dec 22, 17:00", or
 * "Dec 22 · any time" when the paper gave the date and no time (kept as the
 * whole day, 00:00–23:59, by the reader).
 */
export function appointmentLabel(startIso: string | null, endIso: string | null, timeZone: string): string {
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(new Date(iso));
  const clock = (iso: string) => wallClockOf(iso, timeZone)?.slice(11, 16) ?? '';
  const date = (iso: string) => wallClockOf(iso, timeZone)?.slice(0, 10) ?? '';

  if (startIso === null) return endIso === null ? 'No appointment' : `By ${day(endIso)}, ${clock(endIso)}`;
  if (endIso === null) return `${day(startIso)}, ${clock(startIso)}`;
  if (date(startIso) === date(endIso)) {
    if (clock(startIso) === '00:00' && clock(endIso) === '23:59') return `${day(startIso)} · any time`;
    return `${day(startIso)}, ${clock(startIso)}–${clock(endIso)}`;
  }
  return `${day(startIso)}, ${clock(startIso)} – ${day(endIso)}, ${clock(endIso)}`;
}
