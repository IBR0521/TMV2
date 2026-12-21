import { describe, expect, it } from 'vitest';
import { choiceFromPhoton, choicesFromPhoton, stateCode, type PhotonFeature } from '../../src/domain/address';

/** What Photon answered for "Costco Woodstock GA" on 15 December 2026. */
const COSTCO: PhotonFeature = {
  geometry: { coordinates: [-84.5152188, 34.1198727] },
  properties: {
    name: 'Costco',
    housenumber: '113',
    street: 'Lincoln Street',
    city: 'Woodstock',
    state: 'Georgia',
    postcode: '30188',
    countrycode: 'US',
    osm_key: 'shop',
  },
};

describe('stateCode', () => {
  it('turns a state name into its two letters', () => {
    expect(stateCode('Georgia')).toBe('GA');
    expect(stateCode('new york')).toBe('NY');
    expect(stateCode('District of Columbia')).toBe('DC');
  });

  it('passes a code through and refuses anything else', () => {
    expect(stateCode('tx')).toBe('TX');
    expect(stateCode('ZZ')).toBeNull();
    expect(stateCode('Ontario')).toBeNull();
    expect(stateCode(undefined)).toBeNull();
  });
});

describe('choiceFromPhoton', () => {
  it('reads a named place as its name, a US address and its coordinates', () => {
    expect(choiceFromPhoton(COSTCO)).toEqual({
      label: 'Costco',
      address: '113 Lincoln Street, Woodstock, GA 30188',
      state: 'GA',
      lat: 34.1198727,
      lng: -84.5152188,
    });
  });

  it('labels a plain street address by its street line', () => {
    const house: PhotonFeature = {
      geometry: { coordinates: [-96.8, 32.7] },
      properties: { housenumber: '4700', street: 'Sunbelt Drive', town: 'Dallas', state: 'Texas', countrycode: 'US' },
    };
    expect(choiceFromPhoton(house)).toMatchObject({
      label: '4700 Sunbelt Drive',
      address: '4700 Sunbelt Drive, Dallas, TX',
    });
  });

  // What Photon answered for "Great Southwest Pkwy" on 21 December 2026: a
  // road picked as itself has no street field, only its name.
  it('keeps the road when a road is picked', () => {
    const road: PhotonFeature = {
      geometry: { coordinates: [-84.5593352, 33.7441096] },
      properties: {
        name: 'Great Southwest Parkway Southwest',
        city: 'South Fulton',
        county: 'Fulton',
        state: 'Georgia',
        postcode: '30336',
        countrycode: 'US',
        osm_key: 'highway',
      },
    };
    expect(choiceFromPhoton(road)).toMatchObject({
      label: 'Great Southwest Parkway Southwest',
      address: 'Great Southwest Parkway Southwest, South Fulton, GA 30336',
    });
  });

  it('does not put a business name where the street goes', () => {
    const noStreet: PhotonFeature = {
      geometry: { coordinates: [-84.5, 33.7] },
      properties: { name: 'Acme Cold Storage', city: 'Atlanta', state: 'Georgia', countrycode: 'US', osm_key: 'building' },
    };
    expect(choiceFromPhoton(noStreet)).toMatchObject({ label: 'Acme Cold Storage', address: 'Atlanta, GA' });
  });

  it('skips what no truck delivers to: cities, other countries, missing states', () => {
    const city: PhotonFeature = {
      geometry: { coordinates: [-84.5, 34.1] },
      properties: { name: 'Woodstock', state: 'Georgia', countrycode: 'US', osm_key: 'place' },
    };
    const canada: PhotonFeature = {
      ...COSTCO,
      properties: { ...COSTCO.properties, countrycode: 'CA', state: 'Ontario' },
    };
    const noState: PhotonFeature = { ...COSTCO, properties: { ...COSTCO.properties, state: undefined } };

    expect(choiceFromPhoton(city)).toBeNull();
    expect(choiceFromPhoton(canada)).toBeNull();
    expect(choiceFromPhoton(noState)).toBeNull();
    expect(choiceFromPhoton({ properties: COSTCO.properties })).toBeNull();
  });
});

describe('choicesFromPhoton', () => {
  it('keeps the search order and drops repeats', () => {
    const again = { ...COSTCO, geometry: { coordinates: [-84.51, 34.12] } };
    const choices = choicesFromPhoton([COSTCO, again, { properties: {} }]);
    expect(choices).toHaveLength(1);
    expect(choices[0]?.lat).toBe(34.1198727);
  });
});
