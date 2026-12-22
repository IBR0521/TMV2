import { type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import type { Fix } from '@/domain/geofence';

/**
 * Telling the office where the truck is, without anybody typing it.
 *
 * Two ways. In the installed Android app a service of our own does all of it
 * (android/app/src/main/java/com/truckmates/driver/tracking): Android's
 * location, the buffer and the request, so it carries on with the screen off,
 * with the app swiped away and after the phone restarts, until the server says
 * the driver has no load on the go. This file only starts it. In a browser the
 * page does it, which the specification only allows while the page is
 * visible: partial, and honest about it — better than nothing at a dock, where
 * the driver has the app open to photograph paperwork anyway.
 *
 * Nothing here decides anything. It collects readings and posts them; what
 * they mean for the load is worked out on the server, in one place, where the
 * stops and the facilities are.
 */
const ENDPOINT = '/api/driver/position';

/** The installed app's tracking service: tracking/TrackingPlugin.java. */
type TrackingPlugin = {
  start(options: { origin: string }): Promise<{ always: boolean }>;
  stop(): Promise<void>;
  addListener(
    event: 'noticed',
    heard: (event: { stopIds: string[] }) => void,
  ): Promise<PluginListenerHandle>;
};

const Tracking = registerPlugin<TrackingPlugin>('Tracking');

/** Hold readings this long before sending, so a drive is one request a minute. */
const HOLD_MS = 60_000;

/**
 * How often to say "still here" when the phone has stopped moving.
 *
 * The plugin only speaks when the truck has moved, which is the right way to
 * spend a battery and exactly wrong for this: a truck at a dock does not
 * move, so the phone goes quiet at the one moment anybody wants to hear from
 * it. The geofence needs readings spanning several minutes in one place
 * before it will believe an arrival, and it was never going to get them.
 *
 * So a standing truck repeats its last known position on a timer. Nothing is
 * invented — if it had moved 25 metres the plugin would have said so — and
 * the reading carries the time it was repeated, because "still here now" is
 * the fact being recorded.
 */
const STILL_HERE_MS = 90_000;

/** And send anyway at this many, so a fast road does not build a backlog. */
const HOLD_MOST = 20;

/**
 * What a failed send may keep. Positions are cheap to lose — the next one
 * re-establishes where the truck is — so this is a small buffer, not an
 * outbox. Paperwork gets an outbox; whereabouts do not need one.
 */
const KEEP_MOST = 200;

export type Watching = { stop: () => void };

type Sent = { kept: number; noticed: string[] };

/** True inside the installed Android app, false in a browser. */
function native(): boolean {
  const capacitor = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return capacitor?.isNativePlatform?.() === true;
}

/** Send a batch of readings from the page. */
async function post(fixes: readonly Fix[]): Promise<Sent> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fixes }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as Sent;
}

/**
 * Ask to show notifications, once, before tracking starts.
 *
 * Android 13 and later need this to show "Telling the office where the truck
 * is", the notification that keeps the location service in the foreground
 * and tells the driver it is running. Nothing asked for it before, so the
 * service ran unseen, and Android is quicker to stop what nobody can see.
 * The same permission later lets dispatch's alerts through. A refusal is the
 * driver's to make, and tracking starts either way.
 */
async function askToNotify(): Promise<void> {
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const now = await PushNotifications.checkPermissions();
    if (now.receive === 'prompt' || now.receive === 'prompt-with-rationale') {
      await PushNotifications.requestPermissions();
    }
  } catch {
    // No plugin in this build, or the question could not be asked: carry on.
  }
}

/**
 * Start reporting. Returns the way to stop, which the driver app calls when
 * the screen goes away.
 */
export async function watchWhereIAm(
  onNoticed?: (stopIds: readonly string[]) => void,
): Promise<Watching> {
  if (native()) return watchNatively(onNoticed);

  const held: Fix[] = [];
  let lastSentAt = 0;
  let sending = false;
  let stopped = false;

  async function flush(force: boolean): Promise<void> {
    if (stopped || sending || held.length === 0) return;
    if (!force && held.length < HOLD_MOST && Date.now() - lastSentAt < HOLD_MS) return;

    const batch = held.splice(0, held.length);
    sending = true;

    try {
      const body = await post(batch);
      lastSentAt = Date.now();
      if (body.noticed.length > 0) onNoticed?.(body.noticed);
    } catch {
      // No signal, or the server said no. Put them back at the front — they
      // are still true — and drop the oldest if this goes on.
      held.unshift(...batch);
      if (held.length > KEEP_MOST) held.splice(0, held.length - KEEP_MOST);
    } finally {
      sending = false;
    }
  }

  /** The last thing the phone actually saw, for repeating while it stands. */
  let latest: Fix | null = null;

  function take(fix: Fix): void {
    latest = fix;
    held.push(fix);
    void flush(false);
  }

  const stillHere = setInterval(() => {
    if (stopped || latest === null) return;

    // Only when nothing fresh has come in: a moving truck says where it is
    // on its own and does not need telling twice.
    const quiet = Date.now() - Date.parse(latest.at) >= STILL_HERE_MS;
    if (!quiet) return;

    take({ ...latest, at: new Date().toISOString() });
  }, STILL_HERE_MS);

  // The browser. Only while the page is showing, because that is all a page
  // is allowed; the driver app is open at a dock, which is where it matters
  // most.
  if (typeof navigator === 'undefined' || navigator.geolocation === undefined) {
    clearInterval(stillHere);
    return { stop: () => undefined };
  }

  const id = navigator.geolocation.watchPosition(
    (position) => {
      take({
        at: new Date(position.timestamp).toISOString(),
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracyM: position.coords.accuracy,
      });
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
  );

  // Send what is held when the app goes away, which on a phone is the last
  // chance there will be.
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden') void flush(true);
  };
  document.addEventListener('visibilitychange', onHidden);

  return {
    stop: () => {
      stopped = true;
      clearInterval(stillHere);
      navigator.geolocation.clearWatch(id);
      document.removeEventListener('visibilitychange', onHidden);
    },
  };
}

/**
 * The installed app: hand it to the service, and listen while the app is open.
 *
 * Stopping here only stops listening. The screen going away is the driver
 * closing the app or changing tab, not asking to stop being tracked; the
 * service stops itself when the server says there is no load on the go, or
 * on signing out.
 */
async function watchNatively(
  onNoticed?: (stopIds: readonly string[]) => void,
): Promise<Watching> {
  await askToNotify();

  const heard = await Tracking.addListener('noticed', (event) => onNoticed?.(event.stopIds));

  // Again whenever the app comes back to the front: a load may have been
  // dispatched while it sat in the background, and starting twice is harmless.
  const start = (): void => {
    void Tracking.start({ origin: globalThis.location.origin }).catch(() => undefined);
  };
  const onShown = (): void => {
    if (document.visibilityState === 'visible') start();
  };
  start();
  document.addEventListener('visibilitychange', onShown);

  return {
    stop: () => {
      document.removeEventListener('visibilitychange', onShown);
      void heard.remove();
    },
  };
}

/** Signing out: stop now, rather than at the service's next request. */
export async function stopTracking(): Promise<void> {
  if (!native()) return;
  await Tracking.stop().catch(() => undefined);
}
