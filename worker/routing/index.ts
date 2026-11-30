import type { Router } from './router';
import { standInRouter } from './stand-in';
import { valhallaRouter } from './valhalla';

export type { Route, Router } from './router';

/**
 * Which router this carrier gets.
 *
 * The real one when a routing server has been set up (phase 7b), the
 * stand-in otherwise — the same arrangement as the document reader and the
 * email sender, and for the same reason: the whole path works on a laptop,
 * and what answered is written on the figure so nobody can mistake one for
 * the other.
 */
export function router(): Router {
  const url = process.env.VALHALLA_URL;

  return url === undefined || url.trim() === '' ? standInRouter() : valhallaRouter(url);
}
