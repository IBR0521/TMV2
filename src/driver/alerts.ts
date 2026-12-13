import { browserDb } from '@/server/db/browser';

/**
 * Turning notifications on, from the phone.
 *
 * Three things have to happen in order, and all three can refuse: the browser
 * has to support push at all, the person has to allow it from a real tap, and
 * the push service has to issue an address for this device. Only then is there
 * anything to write down.
 *
 * On an iPhone none of it works until the app is on the Home Screen, which is
 * why the screen walks through that first.
 */
export type AlertState =
  | 'unsupported'
  | 'needs_install'
  | 'off'
  | 'on'
  | 'refused';

export function standalone(): boolean {
  if (typeof window === 'undefined') return false;

  return (
    window.matchMedia('(display-mode: standalone)').matches
    // iOS Safari's own flag, which predates the standard one.
    || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function onAnIPhone(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export async function alertState(): Promise<AlertState> {
  if (typeof window === 'undefined') return 'unsupported';

  // The installed Android app answers for itself. It has no PushManager —
  // there is no browser here — so the check below would call it unsupported
  // when it is the one phone that supports this best.
  if (native()) {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const asked = await PushNotifications.checkPermissions();

    if (asked.receive === 'denied') return 'refused';
    return asked.receive === 'granted' ? 'on' : 'off';
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    // An iPhone that has not been installed yet has no PushManager at all,
    // which is a different thing to tell somebody than "your phone cannot".
    return onAnIPhone() && !standalone() ? 'needs_install' : 'unsupported';
  }

  if (Notification.permission === 'denied') return 'refused';

  const registration = await navigator.serviceWorker.getRegistration('/d');
  const already = await registration?.pushManager.getSubscription();

  return already ? 'on' : 'off';
}

/** The public key, as the browser wants it: raw bytes, not base64url. */
function keyBytes(base64url: string): Uint8Array {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const raw = atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export type TurnedOn = { ok: true } | { ok: false; because: string };


/**
 * Turning alerts on inside the installed Android app.
 *
 * A different road to the same place. There is no browser here to hand out
 * an address, so Android gives a token through Firebase instead, and the row
 * it writes says kind 'fcm' with no keys — the sender reads the row and knows
 * which way to post. Nothing above this function cares.
 *
 * Firebase is banned by CLAUDE.md rule 5 everywhere but here, agreed on
 * 13 December 2026: an Android app cannot receive web push, and this is the
 * only route there is.
 */
async function turnOnNativeAlerts(
  companyId: string,
  driverId: string,
): Promise<TurnedOn> {
  const { PushNotifications } = await import('@capacitor/push-notifications');

  const asked = await PushNotifications.requestPermissions();
  if (asked.receive !== 'granted') {
    return { ok: false, because: 'Your phone refused. Turn notifications on in its settings.' };
  }

  // register() answers through an event rather than a promise, so this waits
  // for whichever of the two arrives first.
  const token = await new Promise<string | null>((settle) => {
    let answered = false;
    const once = (value: string | null): void => {
      if (answered) return;
      answered = true;
      settle(value);
    };

    void PushNotifications.addListener('registration', (value) => once(value.value));
    void PushNotifications.addListener('registrationError', () => once(null));
    void PushNotifications.register();

    // Firebase not being set up looks exactly like Firebase being slow, until
    // it does not come back at all.
    setTimeout(() => once(null), 15_000);
  });

  if (token === null) {
    return { ok: false, because: 'This phone could not be registered for alerts.' };
  }

  const db = browserDb();
  await db.from('push_subscriptions').delete().eq('endpoint', token);

  const { error } = await db.from('push_subscriptions').insert({
    company_id: companyId,
    driver_id: driverId,
    kind: 'fcm',
    endpoint: token,
    p256dh: null,
    auth: null,
  });

  if (error) return { ok: false, because: 'That could not be saved. Try again.' };

  return { ok: true };
}

/** True inside the installed Android app, false in a browser. */
function native(): boolean {
  const capacitor = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return capacitor?.isNativePlatform?.() === true;
}

export async function turnOnAlerts(companyId: string, driverId: string): Promise<TurnedOn> {
  if (native()) return turnOnNativeAlerts(companyId, driverId);

  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) return { ok: false, because: 'Alerts are not set up for this carrier yet.' };

  const registration = await navigator.serviceWorker.getRegistration('/d');
  if (registration === undefined) {
    return { ok: false, because: 'The app is still starting. Try again in a moment.' };
  }

  // Must come from the tap itself: iOS refuses a permission prompt that is
  // not the direct result of something somebody did.
  const allowed = await Notification.requestPermission();
  if (allowed !== 'granted') {
    return { ok: false, because: 'Your phone refused. Turn notifications on in its settings.' };
  }

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key) as BufferSource,
  });

  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;

  if (p256dh === undefined || auth === undefined) {
    return { ok: false, because: 'This phone did not give us an address to send to.' };
  }

  // Taken off and put on again rather than updated in place: a driver may
  // insert and delete their own devices and nothing else, and this revives
  // one the push service had retired without needing a third permission.
  const db = browserDb();
  await db.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);

  const { error } = await db.from('push_subscriptions').insert({
    company_id: companyId,
    driver_id: driverId,
    endpoint: subscription.endpoint,
    p256dh,
    auth,
  });

  if (error) return { ok: false, because: 'That could not be saved. Try again.' };

  return { ok: true };
}

export async function turnOffAlerts(): Promise<void> {
  if (native()) {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    // There is no address to delete by here — the token is Firebase's, not
    // ours — so the rows for this driver's apps go, and the next time they
    // turn alerts on a fresh token takes their place.
    await PushNotifications.removeAllListeners();
    await browserDb().from('push_subscriptions').delete().eq('kind', 'fcm');
    return;
  }

  const registration = await navigator.serviceWorker.getRegistration('/d');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  await browserDb().from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  await subscription.unsubscribe();
}
