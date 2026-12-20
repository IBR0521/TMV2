import { type AddressChoice, choicesFromPhoton, type PhotonFeature } from '@/domain/address';

/**
 * Suggestions while somebody types an address, from Photon: a free search over
 * OpenStreetMap run by komoot, with no key and no account (owner's choice,
 * 15 December 2026).
 *
 * Called from the browser, so what is typed goes straight from the person's
 * computer to the search and never through TruckMates' servers or keys. Only
 * the address text is sent — no company, no user, nothing that says who asked.
 *
 * A failed search is not an error worth showing: the person can still type
 * the address and the Census geocoder looks it up as it always did, or they
 * can drop the pin by hand.
 */
const PHOTON = 'https://photon.komoot.io/api/';

/** The US, Alaska, Hawaii and Puerto Rico included. */
const US_BOX = '-180,17,-64,72';

export async function suggestAddresses(text: string, signal: AbortSignal): Promise<AddressChoice[]> {
  const query = text.trim();
  if (query.length < 4) return [];

  const url = `${PHOTON}?${new URLSearchParams({ q: query, limit: '8', lang: 'en', bbox: US_BOX })}`;

  try {
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) return [];
    const body = (await response.json()) as { features?: PhotonFeature[] };
    return choicesFromPhoton(body.features ?? []).slice(0, 6);
  } catch {
    return [];
  }
}
