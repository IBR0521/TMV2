/**
 * The driver app's decisions, as pure functions.
 *
 * No database, no network, no clock. That matters more here than anywhere else
 * in TruckMates: this code runs on a phone in a yard with no signal, where
 * nothing can be looked up and nothing can be retried, so every decision the
 * screen makes has to be made from what is already on the phone.
 *
 * The time is always passed in. A driver's phone clock is the only clock that
 * knows when they actually arrived, and it is handed to these functions rather
 * than read by them, so a test can be a plain object.
 */
export type DriverStop = {
  id: string;
  seq: number;
  type: 'pickup' | 'delivery';
  facilityName: string | null;
  address: string | null;
  /** The appointment as a wall clock at that dock, with the dock's zone. */
  apptStart: string | null;
  apptEnd: string | null;
  timezone: string;
  reference: string | null;
  notes: string | null;
  arrivedAt: string | null;
  departedAt: string | null;
};

/**
 * A load as the phone holds it.
 *
 * Deliberately thin. There is no broker, no rate and no truck on it: the
 * approved driver screen shows none of those, and every field here is a
 * database policy that has to let a driver read something. A driver's world is
 * their own loads, the docks on them and their own paperwork, and nothing else
 * (CLAUDE.md rule 1).
 */
export type DriverLoad = {
  id: string;
  loadNumber: string;
  status: 'dispatched' | 'in_transit' | 'delivered';
  stops: DriverStop[];
  /** Photographs the office cannot use, and what is wrong with them. */
  retakes: Retake[];
  /**
   * When the last stop was left, for a delivered load. Optional because a
   * phone may still hold loads it saved before this was sent.
   */
  deliveredAt?: string | null;
  /** Whether a usable POD is on the load: one the office has not sent back. */
  podIn?: boolean;
};

/**
 * A photograph that has to be taken again.
 *
 * It goes to the driver and not only to the office because the driver is the
 * only person who can fix it, and only while they are still near the paper.
 */
export type Retake = { documentId: string; kind: string; words: string };

export const FACT_KINDS = ['arrived', 'departed', 'document_captured'] as const;

export type FactKind = (typeof FACT_KINDS)[number];

/**
 * One tap, as it sits in the outbox.
 *
 * The id is made on the phone when the tap happens, which is what makes
 * sending the outbox twice harmless — the second send is refused by the
 * database rather than applied again.
 */
export type OutboxItem = {
  id: string;
  kind: FactKind;
  /** Null for a photograph of the driver's own paperwork. */
  loadId: string | null;
  stopId: string | null;
  /** The phone's clock, at the moment of the tap. */
  happenedAt: string;
  /** How many times we have tried to send it, for the "stuck" case. */
  attempts: number;
  /**
   * When the office took it. It stays on the phone after that, and keeps
   * being shown, until the office's own copy of the load shows it — the
   * worker applies facts a moment later, and a tap that springs back off the
   * screen in between is a tap a driver makes again.
   */
  sentAt?: string;
  payload?: Record<string, unknown>;
};

// ---------------------------------------------------------------------------
// Which load, which stop
// ---------------------------------------------------------------------------
/**
 * The load the driver is on.
 *
 * A load being driven beats one that is only dispatched, because that is where
 * the truck is. Among equals the earliest appointment wins, and a load with no
 * appointment at all sorts last rather than first: a load nobody has given a
 * time for should not push aside one that is due in an hour.
 */
export function currentLoad(loads: readonly DriverLoad[]): DriverLoad | null {
  const live = loads.filter((load) => load.status !== 'delivered');
  if (live.length === 0) return null;

  const ranked = [...live].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'in_transit' ? -1 : 1;

    const first = nextAppointment(a);
    const second = nextAppointment(b);
    if (first === second) return a.loadNumber.localeCompare(b.loadNumber);
    if (first === null) return 1;
    if (second === null) return -1;
    return first < second ? -1 : 1;
  });

  return ranked[0] ?? null;
}

/** The loads to show under the current one, in the order they come up. */
export function upcoming(loads: readonly DriverLoad[]): DriverLoad[] {
  const current = currentLoad(loads);
  return loads.filter((load) => load.status !== 'delivered' && load.id !== current?.id);
}

/**
 * How long a delivered load can stay on the phone, waiting for its POD.
 *
 * Found by the owner, 22 December 2026: the last Departed turned the load
 * delivered, the phone dropped it, and with it the only place to send its POD
 * and BOL. A POD is often photographed in the cab after pulling out, or that
 * evening, and a retake can come back days later. Fourteen days is the window
 * the driver's website already nags about a missing POD in
 * (app/(office)/_driver/needs-you.ts); the server sends the phone nothing
 * delivered before it.
 */
export const PAPERWORK_DAYS = 14;

/** Once the POD is in, a delivered load stays this long for the rest (BOL, receipts). */
const AFTER_POD_HOURS = 24;

/**
 * Delivered loads still on the phone, the most recent first: those still
 * missing a POD, those the office sent a photograph back on, and anything
 * delivered in the last day.
 */
export function delivered(loads: readonly DriverLoad[], now: Date): DriverLoad[] {
  const recent = now.getTime() - AFTER_POD_HOURS * 3_600_000;
  const oldest = now.getTime() - PAPERWORK_DAYS * 86_400_000;

  return loads
    .filter((load) => {
      if (load.status !== 'delivered') return false;
      const at = load.deliveredAt == null ? null : Date.parse(load.deliveredAt);
      // A phone holding a load from before deliveredAt was sent: keep it until
      // the next sync brings the date.
      if (at === null || Number.isNaN(at)) return true;
      if (at < oldest) return false;
      return load.podIn !== true || (load.retakes ?? []).length > 0 || at >= recent;
    })
    .sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? ''));
}

/**
 * The loads paperwork can go on, the likeliest first: the one being run, then
 * the ones just delivered.
 */
export function paperworkLoads(loads: readonly DriverLoad[], now: Date): DriverLoad[] {
  const current = currentLoad(loads);
  return [...(current === null ? [] : [current]), ...delivered(loads, now)];
}

function nextAppointment(load: DriverLoad): string | null {
  const stop = nextStop(load);
  return stop?.apptStart ?? null;
}

/**
 * The stop the driver is working on: the first one they have not left yet.
 *
 * Stops are driven in order, so this is the first with no departure. A load
 * whose last stop has been left has no next stop, which is what makes the
 * screen say the load is done rather than offering a button for nothing.
 */
export function nextStop(load: DriverLoad): DriverStop | null {
  const ordered = [...load.stops].sort((a, b) => a.seq - b.seq);
  return ordered.find((stop) => stop.departedAt === null) ?? null;
}

// ---------------------------------------------------------------------------
// What the one big button does
// ---------------------------------------------------------------------------
export type StopAction =
  | { kind: 'arrive'; label: string }
  | { kind: 'depart'; label: string }
  | { kind: 'none'; label: string };

/**
 * The next thing to tap, for the stop on screen.
 *
 * One button, one meaning, because it is pressed with a thumb in a yard. The
 * wording is the driver's own: "I've arrived", not "Record arrival".
 */
export function stopAction(stop: DriverStop | null): StopAction {
  if (stop === null) return { kind: 'none', label: 'Load finished' };
  if (stop.arrivedAt === null) return { kind: 'arrive', label: "I've arrived" };
  if (stop.departedAt === null) {
    return {
      kind: 'depart',
      label: stop.type === 'pickup' ? 'Loaded and leaving' : 'Unloaded and leaving',
    };
  }
  return { kind: 'none', label: 'Stop finished' };
}

/** Stop 2 of 3 · Delivery — what the caption above the card says. */
export function stopCaption(load: DriverLoad, stop: DriverStop | null): string {
  if (stop === null) return 'Every stop done';
  const ordered = [...load.stops].sort((a, b) => a.seq - b.seq);
  const at = ordered.findIndex((entry) => entry.id === stop.id) + 1;
  return `Stop ${at} of ${ordered.length} · ${stop.type === 'pickup' ? 'Pickup' : 'Delivery'}`;
}

// ---------------------------------------------------------------------------
// Making a fact, and showing it before it has been sent
// ---------------------------------------------------------------------------
/** The outbox item for a tap. `id` and `at` come from the phone. */
export function factFor(args: {
  id: string;
  kind: FactKind;
  loadId: string | null;
  stopId: string | null;
  at: string;
  payload?: Record<string, unknown>;
}): OutboxItem {
  return {
    id: args.id,
    kind: args.kind,
    loadId: args.loadId,
    stopId: args.stopId,
    happenedAt: args.at,
    attempts: 0,
    ...(args.payload === undefined ? {} : { payload: args.payload }),
  };
}

/**
 * The load as it looks once a tap has happened but before anything was sent.
 *
 * Without this a driver taps "I've arrived" in a yard with no signal and the
 * screen does nothing until the signal comes back, which is exactly when they
 * would tap it again. The stamp is the phone's time, which is also what the
 * server will store, so the screen is not lying while it waits.
 *
 * Only the driver's own facts are applied this way. Nothing else about the
 * load is touched, because nothing else is the driver's to change.
 */
export function withFact(load: DriverLoad, item: OutboxItem): DriverLoad {
  if (item.loadId !== load.id || item.stopId === null) return load;
  if (item.kind === 'document_captured') return load;

  return {
    ...load,
    stops: load.stops.map((stop) => {
      if (stop.id !== item.stopId) return stop;
      if (item.kind === 'arrived') {
        return stop.arrivedAt === null ? { ...stop, arrivedAt: item.happenedAt } : stop;
      }
      return stop.departedAt === null ? { ...stop, departedAt: item.happenedAt } : stop;
    }),
  };
}

/** Every pending fact, oldest first: they are applied in the order they happened. */
export function inOrder(outbox: readonly OutboxItem[]): OutboxItem[] {
  return [...outbox].sort((a, b) =>
    a.happenedAt === b.happenedAt ? a.id.localeCompare(b.id) : a.happenedAt < b.happenedAt ? -1 : 1,
  );
}

/**
 * What the sync badge says.
 *
 * Offline is worth saying out loud; a queue that is merely waiting its turn is
 * not, so a count of zero while online shows nothing at all.
 */
export function syncBadge(args: {
  online: boolean;
  outbox: readonly OutboxItem[];
}): { offline: boolean; waiting: number } {
  // Only what the office has not taken yet. A fact being carried the last few
  // feet — sent, not applied — is not something to put a number on.
  return { offline: !args.online, waiting: args.outbox.filter((item) => item.sentAt === undefined).length };
}

/**
 * Whether a fact still has to be shown from the phone's own copy.
 *
 * Once the office's version of the load carries the stamp, the fact has
 * arrived all the way and the phone can forget it. Until then the phone keeps
 * showing it, because it is true: the driver did arrive, whatever the office
 * has caught up with.
 *
 * A photograph is forgotten as soon as the office has the fact. Nothing on the
 * driver's screen depends on what happens to it afterwards.
 */
export function stillShows(loads: readonly DriverLoad[], item: OutboxItem): boolean {
  if (item.kind === 'document_captured') return false;
  if (item.stopId === null) return false;

  const stop = loads.flatMap((load) => load.stops).find((entry) => entry.id === item.stopId);
  if (stop === undefined) return false;

  return item.kind === 'arrived' ? stop.arrivedAt === null : stop.departedAt === null;
}

/**
 * An item that has been tried too often is stuck, and the driver should be
 * told rather than left watching a number that never goes down. Ten attempts
 * is about a day of opening the app at a dock.
 */
export const STUCK_AFTER = 10;

export function stuck(outbox: readonly OutboxItem[]): OutboxItem[] {
  return outbox.filter((item) => item.attempts >= STUCK_AFTER);
}

// ---------------------------------------------------------------------------
// The appointment, in the dock's own time
// ---------------------------------------------------------------------------
/**
 * "Today 14:00–16:00", in the time at that dock.
 *
 * A driver crossing from Memphis to Atlanta is in a different zone from the
 * one the appointment is in, and the phone's own clock is no guide to what the
 * dock means by two o'clock. `now` is passed in so "Today" and "Tomorrow" can
 * be worked out without reading a clock.
 */
export function appointmentWords(stop: DriverStop, now: Date): string {
  // A deadline alone is still a time to be there by.
  if (stop.apptStart === null && stop.apptEnd !== null && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(stop.apptEnd)) {
    return `By ${dayWord(stop.apptEnd, now, stop.timezone)} ${clock(stop.apptEnd)}`;
  }
  if (stop.apptStart === null) return 'No appointment given';
  // A value that is not a wall clock is a bug upstream, but a driver standing
  // at a dock should see the rest of their stop rather than a broken screen.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(stop.apptStart)) {
    return 'No appointment given';
  }

  const day = dayWord(stop.apptStart, now, stop.timezone);
  const from = clock(stop.apptStart);
  const to = stop.apptEnd === null ? null : clock(stop.apptEnd);

  // A date with no time on the paper is kept as the whole day.
  if (from === '00:00' && to === '23:59') return `${day}, any time`;
  return to === null ? `${day} ${from}` : `${day} ${from}–${to}`;
}

function clock(wallClock: string): string {
  return wallClock.slice(11, 16);
}

function dayWord(wallClock: string, now: Date, timeZone: string): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const date = wallClock.slice(0, 10);
  if (date === today) return 'Today';

  const tomorrow = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now.getTime() + 86_400_000));

  if (date === tomorrow) return 'Tomorrow';

  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  // Read as UTC on purpose: only the date is wanted, and the wall clock has
  // no zone of its own.
  }).format(new Date(`${wallClock.slice(0, 16)}:00Z`));
}

/**
 * Where "Navigate" sends a driver.
 *
 * An address and nothing else, because TruckMates does not know the truck's
 * height or weight and must not pretend to route around a low bridge. The
 * driver's own navigation app is the one that knows.
 *
 * Apple Maps hands straight off to the app on an iPhone and opens a usable map
 * in the browser everywhere else. Which map to use is the owner's call, and it
 * is one line here when they make it.
 */
export function navigationHref(stop: DriverStop): string | null {
  const where = [stop.facilityName, stop.address].filter((part) => part !== null).join(', ');
  if (where.trim() === '') return null;

  return `https://maps.apple.com/?daddr=${encodeURIComponent(where)}`;
}
