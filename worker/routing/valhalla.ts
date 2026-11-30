import type { Point } from '../../src/domain/distance';
import type { Route, Router } from './router';

/**
 * Valhalla with the truck profile, on the carrier's own server.
 *
 * Written now and called when VALHALLA_URL is set, which is phase 7b: the
 * server, the US OpenStreetMap tiles and the monthly cost all belong to that
 * phase. Until then this file is the half of the seam nobody runs, and the
 * stand-in next door answers instead.
 *
 * The truck costing is what makes this worth a server of its own: bridge
 * heights, weight limits and truck-restricted roads, none of which a
 * straight line knows about.
 */
export function valhallaRouter(url: string): Router {
  return {
    name: 'valhalla',
    route: async (points: readonly Point[]): Promise<Route | null> => {
      if (points.length < 2) return null;

      const response = await fetch(`${url.replace(/\/+$/, '')}/route`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locations: points.map((point) => ({ lat: point.lat, lon: point.lng })),
          costing: 'truck',
          units: 'miles',
          directions_type: 'none',
        }),
      });

      if (!response.ok) return null;

      const body = (await response.json()) as {
        trip?: { summary?: { length?: number } };
      };

      const miles = body.trip?.summary?.length;
      if (typeof miles !== 'number' || !Number.isFinite(miles)) return null;

      const rounded = Math.round(miles);

      return {
        miles: rounded,
        confidence: 'routed',
        words: `${rounded.toLocaleString()} miles by road`,
        by: 'valhalla',
      };
    },
  };
}
