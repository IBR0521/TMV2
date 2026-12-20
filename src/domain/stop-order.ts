/**
 * The order a load's stops are driven in: every pickup first, then every
 * delivery. Always, by itself.
 *
 * The owner's words (20 December 2026): "when it's pick up, it should
 * automatically be on the top of the list." The first fix only put a newly
 * added pickup in front of the deliveries and offered Up and Down for the
 * rest, which left a load read off a rate con with its pickup thirteenth and
 * somebody pressing Up twelve times. Now the order is enforced on every add,
 * edit and removal, and Up and Down only reorder pickups among pickups and
 * deliveries among deliveries: which dock first, never whether to deliver
 * before loading.
 */
export type OrderedStop = { id: string; type: 'pickup' | 'delivery' };

/** Pickups, then deliveries, each keeping the order it had. */
export function pickupsFirst(stops: readonly OrderedStop[]): string[] {
  return [
    ...stops.filter((stop) => stop.type === 'pickup'),
    ...stops.filter((stop) => stop.type === 'delivery'),
  ].map((stop) => stop.id);
}

/**
 * Whether a stop can move one place without crossing into the other kind:
 * the first delivery cannot go up past the last pickup, and the last pickup
 * cannot go down past the first delivery.
 */
export function canMove(
  stops: readonly OrderedStop[],
  stopId: string,
  direction: 'up' | 'down',
): boolean {
  const from = stops.findIndex((stop) => stop.id === stopId);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= stops.length) return false;
  return stops[to]!.type === stops[from]!.type;
}

/** The order with one stop swapped with its neighbour of the same kind, or unchanged. */
export function moveStop(
  stops: readonly OrderedStop[],
  stopId: string,
  direction: 'up' | 'down',
): string[] {
  const order = pickupsFirst(stops);
  const sorted = order.map((id) => stops.find((stop) => stop.id === id)!);
  if (!canMove(sorted, stopId, direction)) return order;
  const from = order.indexOf(stopId);
  const to = direction === 'up' ? from - 1 : from + 1;
  [order[from], order[to]] = [order[to]!, order[from]!];
  return order;
}

/** True when the order actually changes something, so nothing is written for nothing. */
export function isNewOrder(before: readonly string[], after: readonly string[]): boolean {
  return before.length !== after.length || before.some((id, index) => after[index] !== id);
}
