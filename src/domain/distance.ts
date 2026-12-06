/**
 * How far apart two places are, before anybody has a routing server.
 *
 * Pure: no database, no network, no clock.
 *
 * This is not a route. It is the distance across the ground between two
 * points, stretched by the amount a road typically wanders. On a straight
 * interstate lane it lands within a few per cent of real truck miles; on a
 * lane that goes round a mountain range it can be a tenth short (Dallas to
 * Denver, which the tests keep as an example). Everything built on it says
 * "about", and nothing it produces is ever saved without somebody accepting
 * it.
 *
 * Phase 7b replaces it with Valhalla on the carrier's own server, which
 * routes a truck properly: bridge heights, weight limits, the lot. The seam
 * it sits behind (worker/routing) does not change when that arrives.
 */
export type Point = { lat: number; lng: number };

const EARTH_MILES = 3_958.7613;

/** Great-circle distance in miles: the line a bird takes. */
export function straightLineMiles(from: Point, to: Point): number {
  const radians = (degrees: number): number => (degrees * Math.PI) / 180;

  const dLat = radians(to.lat - from.lat);
  const dLng = radians(to.lng - from.lng);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * How much further the road is than the line.
 *
 * 1.17 is the usual figure for long US interstate lanes. Short runs wander
 * more — city streets, a river, a mountain — so they are stretched further,
 * and said to be less certain.
 */
export function roadFactor(straightMiles: number): number {
  if (straightMiles < 50) return 1.35;
  if (straightMiles < 150) return 1.25;
  return 1.17;
}

export type Estimate = {
  /** Rounded to the nearest ten, because the precision is not there. */
  miles: number;
  straightMiles: number;
  /** How much to trust it. */
  confidence: 'rough' | 'fair';
  /** What to show somebody, as the card says it. */
  words: string;
};

export function estimateMiles(from: Point, to: Point): Estimate {
  const straight = straightLineMiles(from, to);
  const miles = Math.round((straight * roadFactor(straight)) / 10) * 10;
  const confidence = straight < 150 ? 'rough' : 'fair';

  return {
    miles,
    straightMiles: Math.round(straight * 10) / 10,
    confidence,
    words:
      confidence === 'fair'
        ? `about ${miles.toLocaleString()} miles`
        : `roughly ${miles.toLocaleString()} miles — short runs wander`,
  };
}

/** The miles across a whole trip, stop to stop. */
export function estimateTrip(points: readonly Point[]): Estimate | null {
  if (points.length < 2) return null;

  let straight = 0;
  for (let index = 1; index < points.length; index += 1) {
    straight += straightLineMiles(points[index - 1] as Point, points[index] as Point);
  }

  const miles = Math.round((straight * roadFactor(straight)) / 10) * 10;
  const confidence = straight < 150 ? 'rough' : 'fair';

  return {
    miles,
    straightMiles: Math.round(straight * 10) / 10,
    confidence,
    words:
      confidence === 'fair'
        ? `about ${miles.toLocaleString()} miles`
        : `roughly ${miles.toLocaleString()} miles — short runs wander`,
  };
}
