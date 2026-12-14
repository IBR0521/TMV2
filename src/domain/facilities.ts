/**
 * Facilities: the docks freight moves through.
 *
 * Pure: no database, no network, no clock.
 *
 * A facility carries its own IANA time zone because phase 3 stores appointment
 * windows against it — an 08:00 appointment means 08:00 at that dock, not at
 * the carrier's office. The US Census geocoder returns coordinates and no time
 * zone, so the zone is chosen in the form from this short list rather than
 * guessed, and a wrong guess about an appointment is a missed appointment.
 */
export const US_TIMEZONES = [
  { zone: 'America/New_York', label: 'Eastern — New York' },
  { zone: 'America/Chicago', label: 'Central — Chicago' },
  { zone: 'America/Denver', label: 'Mountain — Denver' },
  { zone: 'America/Phoenix', label: 'Mountain, no DST — Phoenix' },
  { zone: 'America/Los_Angeles', label: 'Pacific — Los Angeles' },
  { zone: 'America/Anchorage', label: 'Alaska — Anchorage' },
  { zone: 'Pacific/Honolulu', label: 'Hawaii — Honolulu' },
] as const;

export type UsTimezone = (typeof US_TIMEZONES)[number]['zone'];

export function isUsTimezone(zone: string): zone is UsTimezone {
  return US_TIMEZONES.some((entry) => entry.zone === zone);
}

export function timezoneLabel(zone: string): string {
  return US_TIMEZONES.find((entry) => entry.zone === zone)?.label ?? zone;
}

/** Free time before detention starts, as the office says it out loud. */
export function detentionLabel(minutes: number): string {
  if (minutes === 0) return 'No free time';
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} free`;
  }
  if (minutes < 60) return `${minutes} min free`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min free`;
}

export const GEOCODE_STATES = ['pending', 'found', 'not_found', 'manual'] as const;
export type GeocodeState = (typeof GEOCODE_STATES)[number];

export type GeocodeLook = { label: string; tone: 'idle' | 'warning' | 'normal' };

/**
 * What to say about a facility's place on the map.
 *
 * "Not found" is a problem the office can fix by dragging a pin, so it is the
 * one that gets warning colour. Pending is merely a job that has not run yet.
 */
export function geocodeLook(state: GeocodeState, hasCoords: boolean): GeocodeLook {
  if (state === 'manual') return { label: 'Placed by hand', tone: 'idle' };
  if (state === 'found' && hasCoords) return { label: 'On the map', tone: 'idle' };
  if (state === 'not_found') return { label: 'Address not found', tone: 'warning' };
  // "Waiting to be placed" is true before the geocoding job exists and after
  // it does; "Looking it up" would be a small lie on every row until then.
  return { label: 'Waiting to be placed', tone: 'normal' };
}

// ---------------------------------------------------------------------------
// Which clock a dock keeps
// ---------------------------------------------------------------------------

/**
 * The time zone a state is on, for a dock nobody has typed a zone for yet.
 *
 * A document prints "04:00" and means 04:00 at the dock, so the zone is what
 * turns that into a real instant. Reading it off the state is right almost
 * everywhere and is always better than assuming the office's own clock: a
 * carrier in Chicago delivering to Georgia would otherwise see every
 * appointment an hour out.
 *
 * Thirteen states are split across two zones. Each is mapped to the one most
 * of the state keeps, which is a guess — a correct-looking guess, which is the
 * dangerous kind, so anything created from this is left for somebody to check
 * and every stop's zone stays editable.
 */
const ZONE_BY_STATE: Record<string, UsTimezone> = {
  // Eastern
  CT: 'America/New_York', DC: 'America/New_York', DE: 'America/New_York',
  FL: 'America/New_York', GA: 'America/New_York', MA: 'America/New_York',
  MD: 'America/New_York', ME: 'America/New_York', MI: 'America/New_York',
  NC: 'America/New_York', NH: 'America/New_York', NJ: 'America/New_York',
  NY: 'America/New_York', OH: 'America/New_York', PA: 'America/New_York',
  RI: 'America/New_York', SC: 'America/New_York', VA: 'America/New_York',
  VT: 'America/New_York', WV: 'America/New_York', IN: 'America/New_York',
  KY: 'America/New_York',
  // Central
  AL: 'America/Chicago', AR: 'America/Chicago', IA: 'America/Chicago',
  IL: 'America/Chicago', KS: 'America/Chicago', LA: 'America/Chicago',
  MN: 'America/Chicago', MO: 'America/Chicago', MS: 'America/Chicago',
  ND: 'America/Chicago', NE: 'America/Chicago', OK: 'America/Chicago',
  SD: 'America/Chicago', TN: 'America/Chicago', TX: 'America/Chicago',
  WI: 'America/Chicago',
  // Mountain
  CO: 'America/Denver', ID: 'America/Denver', MT: 'America/Denver',
  NM: 'America/Denver', UT: 'America/Denver', WY: 'America/Denver',
  AZ: 'America/Phoenix',
  // Pacific and beyond
  CA: 'America/Los_Angeles', NV: 'America/Los_Angeles',
  OR: 'America/Los_Angeles', WA: 'America/Los_Angeles',
  AK: 'America/Anchorage', HI: 'Pacific/Honolulu',
};

/**
 * The zone for a two-letter state, or the fallback when it is not one we know.
 * The fallback is the carrier's own zone: wrong for a distant dock, but never
 * absent, and a missing zone is the one thing a stop cannot have.
 */
export function zoneForState(state: string | null, fallback: string): string {
  if (state === null) return fallback;
  return ZONE_BY_STATE[state.trim().toUpperCase()] ?? fallback;
}

/**
 * "Atlanta, GA" out of "4180 Fulton Industrial Blvd, Atlanta, GA 30336": the
 * way a lane is written on a load board. Null when the address does not end
 * in a city and a two-letter state, so the caller can fall back to the name.
 */
export function cityOf(address: string | null): string | null {
  if (address === null) return null;
  const match = /(?:^|,)\s*([^,]+?),\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*(?:,\s*(?:USA?|United States))?\s*$/.exec(
    address.trim(),
  );
  if (match === null) return null;
  const city = match[1]!.trim();
  if (/^\d/.test(city)) return null;
  return `${city}, ${match[2]!.toUpperCase()}`;
}
