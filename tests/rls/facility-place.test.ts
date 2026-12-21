import { beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '@/server/context';
import { getFacility, saveFacility } from '@/server/services/facilities';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A facility picked from the address suggestions lands where the search put
 * it, and stays there.
 *
 * The Census geocoder cannot find Costco Woodstock; the place search can. A
 * facility saved with the search's coordinates must be on the map at once and
 * marked placed by hand, so the geocoding job never goes looking for it and
 * never moves it.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let ctx: Ctx;

const COSTCO = { lat: 34.1198727, lng: -84.5152188 };

const base = {
  name: 'Costco Woodstock',
  address: '113 Lincoln Street, Woodstock, GA 30188',
  timezone: 'America/New_York',
  detentionFreeMinutes: 120,
  notes: null,
};

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Places');
  const person = carrier.people.dispatcher;
  ctx = {
    userId: person.userId,
    authId: '',
    email: person.email,
    name: 'dispatcher',
    db: person.db,
    companyId: carrier.companyId,
    role: 'dispatcher',
    driverId: null,
  };
});

describe('a facility picked from the suggestions', () => {
  it('is on the map the moment it is added, found by the search', async () => {
    const id = await saveFacility(ctx, { ...base, place: COSTCO });
    const saved = await getFacility(ctx, id);

    expect(saved?.lat).toBeCloseTo(COSTCO.lat, 6);
    expect(saved?.lng).toBeCloseTo(COSTCO.lng, 6);
    expect(saved?.geocodeStatus).toBe('found');
  });

  it('keeps its spot when only the notes change', async () => {
    const id = await saveFacility(ctx, { ...base, place: COSTCO });
    await saveFacility(ctx, { ...base, id, notes: 'Gate 3.' });
    const saved = await getFacility(ctx, id);

    expect(saved?.lat).toBeCloseTo(COSTCO.lat, 6);
    expect(saved?.geocodeStatus).toBe('found');
  });

  it('moves to a newly picked place on an existing facility', async () => {
    const id = await saveFacility(ctx, base);
    expect((await getFacility(ctx, id))?.geocodeStatus).toBe('pending');

    await saveFacility(ctx, { ...base, id, place: COSTCO });
    const saved = await getFacility(ctx, id);

    expect(saved?.lat).toBeCloseTo(COSTCO.lat, 6);
    expect(saved?.geocodeStatus).toBe('found');
  });

  it('goes back to being looked up when the address is retyped by hand', async () => {
    const id = await saveFacility(ctx, { ...base, place: COSTCO });
    await saveFacility(ctx, { ...base, id, address: '4700 Sunbelt Drive, Dallas, TX 75236' });
    const saved = await getFacility(ctx, id);

    expect(saved?.lat).toBeNull();
    expect(saved?.geocodeStatus).toBe('pending');
  });
});
