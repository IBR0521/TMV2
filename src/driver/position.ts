import { registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import type { Fix } from '@/domain/geofence';

/**
 * Telling the office where the truck is, without anybody typing it.
 *
 * Two ways in, one way out. On a phone running the installed Android app the
 * readings come from Android's own location service, which keeps going with
 * the screen off — that is the whole reason the app was wrapped natively. In a
 * browser they come from the page, which the specification only allows to read
 * a position while it is visible. The browser version is therefore partial and
 * honest about it: better than nothing at a dock, where the driver has the app
 * open to photograph paperwork anyway.
 *
 * Nothing here decides anything. It collects readings and posts them; what
 * they mean for the load is worked out on the server, in one place, where the
 * stops and the facilities are.
 */
const ENDPOINT = '/api/driver/position';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>(
  'BackgroundGeolocation',
);

/**
 * How far the truck has to move before the phone bothers reporting. Twenty-five
 * metres is a truck's length and a half: enough that a phone sitting in a
 * cradle at a dock stops sending the same spot over and over, little enough
 * that pulling off a lot is noticed.
 */
const MOVED_METRES = 25;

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

/**
 * Start reporting. Returns the way to stop, which the driver app calls when
 * the screen goes away.
 */
export async function watchWhereIAm(
  onNoticed?: (stopIds: readonly string[]) => void,
): Promise<Watching> {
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
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fixes: batch }),
        cache: 'no-store',
      });

      if (!response.ok) throw new Error(String(response.status));

      lastSentAt = Date.now();

      const body = (await response.json()) as Sent;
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

  if (native()) {
    const id = await BackgroundGeolocation.addWatcher(
      {
        /**
         * Naming a background message is what makes Android keep the service
         * alive with the screen off, and it is the notification the driver
         * sees while it does. It says what it is for, because a notification
         * a driver does not understand is a notification a driver turns off.
         */
        backgroundTitle: 'TruckMates',
        backgroundMessage: 'Telling the office where the truck is.',
        requestPermissions: true,
        stale: false,
        distanceFilter: MOVED_METRES,
      },
      (location, error) => {
        if (error !== undefined || location === undefined) return;

        take({
          at: new Date(location.time ?? Date.now()).toISOString(),
          lat: location.latitude,
          lng: location.longitude,
          accuracyM: location.accuracy,
        });
      },
    );

    return {
      stop: () => {
        stopped = true;
        clearInterval(stillHere);
        // Swallowed on purpose: the only way this fails is the watcher
        // already being gone, and Capacitor logs a rejected plugin call to
        // the console whether anybody cares or not — which in development
        // puts a red error over the driver's screen for a non-event.
        void BackgroundGeolocation.removeWatcher({ id }).catch(() => undefined);
      },
    };
  }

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
