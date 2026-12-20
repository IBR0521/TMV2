/**
 * Where a stop goes in the order a load is driven.
 *
 * A load is picked up, then delivered: a pickup added later still belongs in
 * front of the deliveries, not after them. A pickup typed in after a rate con
 * was read with only its deliveries ended up last on the load (live site,
 * December 2026). A delivery added later goes on the end.
 *
 * Multi-stop loads are not always this tidy — a second pickup on the way, a
 * drop and hook — which is what moving a stop up or down is for. These only
 * choose a sensible starting place.
 */
export type OrderedStop = { id: string; type: 'pickup' | 'delivery' };

/** The order once a new stop (already at the end of `stops`) is put in place. */
export function placeNewStop(stops: readonly OrderedStop[], newId: string): string[] {
  const others = stops.filter((stop) => stop.id !== newId);
  const added = stops.find((stop) => stop.id === newId);
  if (added === undefined) return stops.map((stop) => stop.id);

  if (added.type === 'delivery') return [...others.map((stop) => stop.id), newId];

  const firstDelivery = others.findIndex((stop) => stop.type === 'delivery');
  const at = firstDelivery === -1 ? others.length : firstDelivery;
  const ids = others.map((stop) => stop.id);
  ids.splice(at, 0, newId);
  return ids;
}

/** The order with one stop swapped with its neighbour, or unchanged at an end. */
export function moveStop(ids: readonly string[], stopId: string, direction: 'up' | 'down'): string[] {
  const order = [...ids];
  const from = order.indexOf(stopId);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= order.length) return order;
  [order[from], order[to]] = [order[to]!, order[from]!];
  return order;
}

/** True when the order actually changes something, so nothing is written for nothing. */
export function isNewOrder(before: readonly string[], after: readonly string[]): boolean {
  return before.length !== after.length || before.some((id, index) => after[index] !== id);
}
