import { estimateTrip } from '../../src/domain/distance';
import type { Route, Router } from './router';

/**
 * Miles for a carrier with no routing server, which is every carrier until
 * phase 7b.
 *
 * It stretches the straight line between the stops (src/domain/distance.ts).
 * That is honest to a few per cent on a long interstate lane and can be a
 * tenth short on one that goes round a mountain range — so everything it
 * produces says "about", and nothing is ever written to a load without
 * somebody accepting it.
 */
export function standInRouter(): Router {
  return {
    name: 'stand-in',
    route: (points): Promise<Route | null> => {
      const estimate = estimateTrip(points);
      if (estimate === null) return Promise.resolve(null);

      return Promise.resolve({
        miles: estimate.miles,
        confidence: estimate.confidence,
        words: estimate.words,
        by: 'stand-in',
      });
    },
  };
}
