import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { serviceDb } from './db';

/**
 * Telling a driver something, on the phone in their pocket.
 *
 * Standard Web Push: the carrier's own keypair, and the address of each
 * device comes from the browser that made it. No account, no SDK, nothing to
 * sign up for (docs/build-plan.md, phase 4 step 9).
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

/** Whether this process can send at all. */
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
  if (!pushWorks()) return { sent: 0, gone: 0 };

  const db = serviceDb();

  const { data: devices, error } = await db
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('company_id', companyId)
    .eq('driver_id', driverId)
    .is('gone_at', null);

  if (error) throw new Error(`push_subscriptions: ${error.message}`);
  if (devices === null || devices.length === 0) return { sent: 0, gone: 0 };

  let sent = 0;
  let gone = 0;

  for (const device of devices) {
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
