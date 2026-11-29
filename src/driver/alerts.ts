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

export async function turnOnAlerts(companyId: string, driverId: string): Promise<TurnedOn> {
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
  const registration = await navigator.serviceWorker.getRegistration('/d');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  await browserDb().from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  await subscription.unsubscribe();
}
