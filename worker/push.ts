import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { serviceDb } from './db';
import { fcmWorks, sendToApp } from './fcm';

/**
 * Telling a driver something, on the phone in their pocket.
 *
 * Two kinds of device, one call. A browser gets standard Web Push: the
 * carrier's own keypair, and the address comes from the browser that made it
 * — no account, no SDK, nothing to sign up for (docs/build-plan.md, phase 4
 * step 9). The installed Android app cannot use that, because there is no
 * browser to hand out an address, so it goes through Firebase Cloud
 * Messaging instead (worker/fcm.ts).
 *
 * Which one a device is, is written on its row. Nothing above this function
 * knows there are two.
 *
 * A notification is not a record. Nothing here writes to audit_log and nothing
 * can be undone — a message that has arrived on a phone has arrived — which is
 * why this is its own kind of rule action rather than one of the automatic
 * ones from phase 4a.
 */
export type Notice = {
  title: string;
  body: string;
  /** Where tapping it should land, inside the driver app. */
  href: string;
  /**
   * Replaces an earlier notification with the same tag rather than stacking
   * another one. A driver whose appointment moves three times should see the
   * latest, not three.
   */
  tag: string;
};

let configured: boolean | null = null;

/** Whether this process can send to a browser. */
export function pushWorks(): boolean {
  if (configured !== null) return configured;

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) {
    console.log('worker: no VAPID keys, so no alerts are sent. Run pnpm vapid.');
    configured = false;
    return false;
  }

  setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return true;
}

/**
 * A device the push service has told us is gone.
 *
 * 404 and 410 mean the subscription is dead — the app was uninstalled, or the
 * browser dropped it. The row is kept with the reason rather than deleted, so
 * a driver who says "I stopped getting alerts" can be told what happened.
 */
/** Whether it can reach any kind of device at all. */
export function anyPushWorks(): boolean {
  return pushWorks() || fcmWorks();
}

async function retire(endpoint: string, reason: string): Promise<void> {
  await serviceDb()
    .from('push_subscriptions')
    .update({ gone_at: new Date().toISOString(), gone_reason: reason })
    .eq('endpoint', endpoint);
}

export type Sent = { sent: number; gone: number };

export async function notifyDriver(
  companyId: string,
  driverId: string,
  notice: Notice,
): Promise<Sent> {
  if (!anyPushWorks()) return { sent: 0, gone: 0 };

  const db = serviceDb();

  const { data: devices, error } = await db
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, kind')
    .eq('company_id', companyId)
    .eq('driver_id', driverId)
    .is('gone_at', null);

  if (error) throw new Error(`push_subscriptions: ${error.message}`);
  if (devices === null || devices.length === 0) return { sent: 0, gone: 0 };

  let sent = 0;
  let gone = 0;

  for (const device of devices) {
    if (device.kind === 'fcm') {
      if (!fcmWorks()) continue;

      const went = await sendToApp(device.endpoint, notice);
      if (went === 'sent') sent += 1;
      else if (went === 'gone') {
        await retire(device.endpoint, 'Firebase said the app is no longer there');
        gone += 1;
      }
      continue;
    }

    if (!pushWorks() || device.p256dh === null || device.auth === null) continue;

    try {
      await sendNotification(
        {
          endpoint: device.endpoint,
          keys: { p256dh: device.p256dh, auth: device.auth },
        },
        JSON.stringify(notice),
        // A load that has just been dispatched is worth a few hours of the
        // push service holding it; after that the driver is looking at the
        // app anyway.
        { TTL: 60 * 60 * 4 },
      );
      sent += 1;
    } catch (problem) {
      if (problem instanceof WebPushError && (problem.statusCode === 404 || problem.statusCode === 410)) {
        await retire(device.endpoint, `the push service said ${problem.statusCode}`);
        gone += 1;
        continue;
      }

      // Anything else is the push service having a bad day. The driver will
      // see it in the app; a failed notification is not worth failing a job
      // over and retrying the rule that produced it.
      console.warn(`worker: a notification could not be sent: ${String(problem)}`);
    }
  }

  if (sent > 0) {
    await db
      .from('push_subscriptions')
      .update({ last_sent_at: new Date().toISOString() })
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .is('gone_at', null);
  }

  return { sent, gone };
}
