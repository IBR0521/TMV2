import type { Point } from '../../src/domain/distance';

/**
 * The seam between TruckMates and whatever works out truck miles.
 *
 * The same shape as the AI reader and the email sender, for the same reason:
 * everything around it — the facts, the rule, the card, the screen — is
 * written against this type, so the whole path can be built and used before
 * the routing server exists (docs/spec/architecture.md, Maps and routing).
 *
 * Two routers: ./valhalla.ts, which asks a self-hosted Valhalla with the
 * truck profile, and ./stand-in.ts, which stretches a straight line. Which
 * one answered is carried on the result, so a figure from a stand-in can
 * never be mistaken for a routed one.
 */
export type Leg = { from: Point; to: Point };

export type Route = {
  /** Total miles for the whole trip. */
  miles: number;
  /** Loaded miles only, where the router can tell them apart. */
  confidence: 'routed' | 'rough' | 'fair';
  /** Said on the card, in words. */
  words: string;
  /** What answered: "valhalla" or "stand-in". */
  by: string;
};

export type Router = {
  readonly name: string;
  /** Null when there is nothing to work it out from. */
  route(points: readonly Point[]): Promise<Route | null>;
};
