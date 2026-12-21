/**
 * Turning a place search result into an address a dock can be found by.
 *
 * The US Census geocoder answers "where is this street address", and it is
 * good at houses and poor at warehouses: a distribution center is often on a
 * private road the Census never numbered, so "113 Lincoln Street, Woodstock,
 * GA" comes back with nothing. A place search over OpenStreetMap (Photon,
 * chosen by the owner on 15 December 2026) knows the building by name and
 * hands back its coordinates directly, so a facility picked from it never
 * needs the Census at all.
 *
 * Pure: the browser does the fetching, this decides what a result means.
 */

/** A place the person can pick: what it is called, its address, where it is. */
export type AddressChoice = {
  /** "Costco", or the street line when the place has no name of its own. */
  label: string;
  /** "113 Lincoln Street, Woodstock, GA 30188". */
  address: string;
  /** Two letters, for the dock's time zone. Null only if the search left it out. */
  state: string | null;
  lat: number;
  lng: number;
};

const STATE_CODES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL',
  indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
  oregon: 'OR', pennsylvania: 'PA', 'puerto rico': 'PR', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX',
  utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV',
  wisconsin: 'WI', wyoming: 'WY',
};

/** "Georgia" → "GA"; a code passes through; anything else is null. */
export function stateCode(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = raw.trim();
  if (/^[A-Za-z]{2}$/.test(text)) {
    const upper = text.toUpperCase();
    return Object.values(STATE_CODES).includes(upper) ? upper : null;
  }
  return STATE_CODES[text.toLowerCase()] ?? null;
}

/** The parts of a Photon result this reads. Everything is optional there. */
export type PhotonFeature = {
  geometry?: { coordinates?: [number, number] | number[] };
  properties?: {
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    town?: string;
    village?: string;
    locality?: string;
    district?: string;
    county?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
    osm_key?: string;
  };
};

/**
 * One result as a choice, or null when it is not somewhere a truck delivers:
 * outside the US, a whole city or county, or missing the state that decides
 * the dock's clock.
 */
export function choiceFromPhoton(feature: PhotonFeature): AddressChoice | null {
  const props = feature.properties ?? {};
  const coords = feature.geometry?.coordinates;
  if (coords === undefined || coords.length < 2) return null;

  const [lng, lat] = coords as [number, number];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if ((props.countrycode ?? '').toUpperCase() !== 'US') return null;

  const state = stateCode(props.state);
  if (state === null) return null;

  const name = (props.name ?? '').trim();
  // A road picked as itself ("Great Southwest Parkway") has its name in name
  // and no street of its own: without this the address kept only the city
  // and the road was lost.
  const isRoad = props.osm_key === 'highway';
  const street = (
    [props.housenumber, props.street].filter(Boolean).join(' ').trim() || (isRoad ? name : '')
  ).trim();

  // A city, a county, a state: a place on the map, but not a dock.
  const isArea = props.osm_key === 'place' || props.osm_key === 'boundary';
  if (street === '' && (name === '' || isArea)) return null;

  const city =
    props.city ?? props.town ?? props.village ?? props.locality ?? props.district ?? props.county;
  const tail = [state, props.postcode].filter(Boolean).join(' ');
  const address = [street, city, tail].filter((part) => part !== undefined && part !== '').join(', ');

  return {
    label: name !== '' && name !== street ? name : street,
    address,
    state,
    lat,
    lng,
  };
}

/** Every usable result, once each, in the order the search ranked them. */
export function choicesFromPhoton(features: readonly PhotonFeature[]): AddressChoice[] {
  const seen = new Set<string>();
  const out: AddressChoice[] = [];

  for (const feature of features) {
    const choice = choiceFromPhoton(feature);
    if (choice === null) continue;
    const key = `${choice.label}|${choice.address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(choice);
  }

  return out;
}
