import { createSign } from 'node:crypto';
import type { Notice } from './push';

/**
 * Telling a driver something on the installed Android app.
 *
 * Web Push cannot reach an Android app — there is no browser to hand out an
 * address — and Android delivers notifications through Firebase Cloud
 * Messaging or not at all. CLAUDE.md rule 5 bans Firebase; this is the one
 * agreed exception, for delivering push and nothing else. No Firestore, no
 * Firebase Auth, no analytics, no SDK on the server.
 *
 * No SDK because none is needed. FCM's HTTP v1 API is one POST with a bearer
 * token, and the token is a signed assertion exchanged for an access token —
 * forty lines of node:crypto rather than a dependency tree whose job is to
 * do the same thing. The same reasoning as the hand-written PDF writer in
 * phase 4b: a library is worth it when the problem is hard, and this one is
 * specified down to the character.
 *
 * Inert without a service account, like every other thing in this codebase
 * that would spend money or need an account. A carrier running on a laptop
 * sends no notifications and is told so once.
 */
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

let account: ServiceAccount | null | undefined;

/**
 * The credential, out of the environment. One JSON blob, as Google hands it
 * out, because asking an owner to split it into three variables is asking
 * for one of them to be pasted wrong.
 */
function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;

  const raw = (process.env.FCM_SERVICE_ACCOUNT ?? '').trim();
  if (raw === '') {
    console.log(
      'worker: no FCM_SERVICE_ACCOUNT, so the Android app gets no notifications. '
        + 'The web driver app still does, through VAPID.',
    );
    account = null;
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      throw new Error('it is missing project_id, client_email or private_key');
    }
    // Pasted into an environment variable, a key's newlines usually arrive
    // escaped. Both forms are accepted rather than one being "wrong".
    account = {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
    };
  } catch (problem) {
    console.error(`worker: FCM_SERVICE_ACCOUNT could not be read — ${String(problem)}`);
    account = null;
  }

  return account;
}

export function fcmWorks(): boolean {
  return serviceAccount() !== null;
}

const base64url = (input: Buffer | string): string =>
  Buffer.from(input).toString('base64url');

type Held = { token: string; until: number };
let held: Held | null = null;

/**
 * An access token, minted and kept for the hour Google gives it.
 *
 * The JWT bearer grant: sign a short assertion with the service account's
 * key, hand it over, get an access token back. Re-minting it per notification
 * would be a round trip to Google before every round trip to Google.
 */
async function accessToken(): Promise<string | null> {
  const credential = serviceAccount();
  if (credential === null) return null;

  // A minute of slack, so a token never expires between being checked and
  // being used.
  if (held !== null && held.until > Date.now() + 60_000) return held.token;

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: credential.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );

  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${signer.sign(credential.private_key, 'base64url')}`;

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!response.ok) {
    console.error(`worker: Google refused the FCM credential (${response.status})`);
    return null;
  }

  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (typeof body.access_token !== 'string') return null;

  held = {
    token: body.access_token,
    until: Date.now() + (body.expires_in ?? 3600) * 1000,
  };

  return held.token;
}

export type Delivery = 'sent' | 'gone' | 'failed';

/**
 * One notification to one app.
 *
 * The data payload carries the same fields the web service worker reads, so
 * the two kinds of device show the driver the same thing. The notification
 * block is what Android draws when the app is not in front.
 */
export async function sendToApp(token: string, notice: Notice): Promise<Delivery> {
  const credential = serviceAccount();
  const bearer = await accessToken();
  if (credential === null || bearer === null) return 'failed';

  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${credential.project_id}/messages:send`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${bearer}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: notice.title, body: notice.body },
          data: { href: notice.href, tag: notice.tag },
          android: {
            // Four hours, the same as the web side: a load dispatched this
            // morning is worth holding; by this afternoon the driver has
            // opened the app anyway.
            ttl: '14400s',
            // Replaces rather than stacks, so an appointment that moves three
            // times is one notification and not three.
            collapse_key: notice.tag,
            notification: { tag: notice.tag },
          },
        },
      }),
    },
  );

  if (response.ok) return 'sent';

  // 404 means the token is no longer registered — the app was uninstalled, or
  // Android reissued it. 403 usually means the credential is wrong, which is
  // ours to fix and not the device's fault.
  if (response.status === 404) return 'gone';

  const said = await response.text().catch(() => '');
  console.warn(`worker: FCM said ${response.status} ${said.slice(0, 200)}`);
  return 'failed';
}

/** Only for tests: forget the cached credential and token. */
export function forgetFcm(): void {
  account = undefined;
  held = null;
}
