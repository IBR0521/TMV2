import { execFileSync } from 'node:child_process';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { notifyDriver, pushWorks } from '../../worker/push';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * Sending a notification, for real, to a push service we are running.
 *
 * The address a push goes to comes out of the subscription row, which means a
 * test can point one at a server of its own and watch what arrives. Nothing
 * is mocked: this is web-push encrypting a payload to a genuine P-256 keypair
 * and posting it, exactly as it would to a phone.
 *
 * It has to be an HTTPS server, because web-push will not speak anything else
 * — which is correct of it, and means this test makes itself a certificate
 * and tells this process to accept it. The flag is put back afterwards.
 *
 * What a laptop cannot check is the other end — that a notification actually
 * lands on an iPhone once the app is on its Home Screen. That is on the
 * end-of-project list with the accounts.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let server: Server;
let endpoint: string;

/** What a browser hands over when a driver turns alerts on. */
function deviceKeys(): { p256dh: string; auth: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();

  return {
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

type Arrived = { headers: Record<string, string | string[] | undefined>; bytes: number };

const arrived: Arrived[] = [];
let answerWith = 201;
let trusted: string | undefined;

/** A certificate for 127.0.0.1, made here and thrown away with the process. */
function selfSigned(): { key: Buffer; cert: Buffer } {
  const where = mkdtempSync(join(tmpdir(), 'truckmates-push-'));
  const key = join(where, 'key.pem');
  const cert = join(where, 'cert.pem');

  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', key,
    '-out', cert,
    '-days', '1',
    '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1',
  ], { stdio: 'ignore' });

  return { key: readFileSync(key), cert: readFileSync(cert) };
}

beforeAll(async () => {
  carrier = await createCarrier(admin, 'Alerts');

  // The carrier fixture registers a device with made-up keys, which is fine
  // for the RLS sweep and useless here: every device in this file is a real
  // keypair pointed at the server below.
  await admin.from('push_subscriptions').delete().eq('company_id', carrier.companyId);

  // Only this test process, only while it runs: the certificate below is its
  // own, and nothing else here talks to anything but localhost.
  trusted = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

  server = createServer(selfSigned(), (request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      arrived.push({ headers: request.headers, bytes: Buffer.concat(chunks).byteLength });
      response.writeHead(answerWith).end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  endpoint = `https://127.0.0.1:${port}/push/${randomUUID()}`;
}, 120_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));

  if (trusted === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  else process.env.NODE_TLS_REJECT_UNAUTHORIZED = trusted;
});

async function register(over: { endpoint?: string } = {}): Promise<string> {
  const where = over.endpoint ?? endpoint;

  const { error } = await admin.from('push_subscriptions').insert({
    company_id: carrier.companyId,
    driver_id: carrier.fleet.driverId,
    endpoint: where,
    ...deviceKeys(),
  });

  if (error) throw new Error(`register: ${error.message}`);
  return where;
}

const notice = {
  title: 'New load #1041',
  body: 'Memphis Rail Yard, 08:00 on Dec 1.',
  href: '/d',
  tag: 'load:test',
};

describe('sending a notification', () => {
  it('is switched on by the keys pnpm vapid wrote', () => {
    expect(pushWorks()).toBe(true);
  });

  it('reaches the device, signed and encrypted', async () => {
    await register();
    arrived.length = 0;

    const sent = await notifyDriver(carrier.companyId, carrier.fleet.driverId, notice);

    expect(sent).toEqual({ sent: 1, gone: 0 });
    expect(arrived).toHaveLength(1);

    // VAPID: the carrier's own key signs the request, which is what the push
    // service checks and the whole reason no account is needed.
    expect(String(arrived[0]?.headers.authorization)).toContain('vapid');
    expect(arrived[0]?.headers['content-encoding']).toBe('aes128gcm');
    // The body is ciphertext, so it is longer than the words that went in.
    expect(arrived[0]?.bytes).toBeGreaterThan(JSON.stringify(notice).length);
  });

  it('sends to every device a driver carries', async () => {
    await register({ endpoint: `${endpoint}-tablet` });
    arrived.length = 0;

    const sent = await notifyDriver(carrier.companyId, carrier.fleet.driverId, notice);

    expect(sent.sent).toBe(2);
    expect(arrived).toHaveLength(2);
  });

  it('says nothing to a driver with no devices', async () => {
    const sent = await notifyDriver(carrier.companyId, carrier.fleet.colleagueDriverId, notice);

    expect(sent).toEqual({ sent: 0, gone: 0 });
  });
});

describe('a device that is gone', () => {
  it('is retired rather than tried for ever', async () => {
    answerWith = 410;
    arrived.length = 0;

    const sent = await notifyDriver(carrier.companyId, carrier.fleet.driverId, notice);
    answerWith = 201;

    expect(sent.sent).toBe(0);
    expect(sent.gone).toBe(2);

    const { data } = await admin
      .from('push_subscriptions')
      .select('gone_at, gone_reason')
      .eq('company_id', carrier.companyId)
      .eq('driver_id', carrier.fleet.driverId);

    expect(data?.every((row) => row.gone_at !== null)).toBe(true);
    // Kept, with the reason, so a driver who stops getting alerts can be told
    // what happened rather than guessed about.
    expect(data?.[0]?.gone_reason).toContain('410');

    const after = await notifyDriver(carrier.companyId, carrier.fleet.driverId, notice);
    expect(after).toEqual({ sent: 0, gone: 0 });
  });
});

/**
 * Two kinds of device, one table.
 *
 * A browser hands out an address and a pair of keys; the installed Android
 * app hands out a Firebase token and no keys at all. Both are a row here, and
 * the database refuses the two ways of getting that wrong — because a web row
 * with no keys cannot be encrypted to, and an FCM row carrying keys is
 * somebody who has confused the two.
 */
describe('a browser and an app', () => {
  it('takes a browser subscription with its keys', async () => {
    const { error } = await admin.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      kind: 'web',
      endpoint: `https://push.test/${randomUUID()}`,
      p256dh: 'a-key',
      auth: 'an-auth',
    });

    expect(error).toBeNull();
  });

  it('takes an app token with none', async () => {
    const { error } = await admin.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      kind: 'fcm',
      endpoint: `fcm-token-${randomUUID()}`,
      p256dh: null,
      auth: null,
    });

    expect(error).toBeNull();
  });

  it('refuses a browser subscription with no keys', async () => {
    const { error } = await admin.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      kind: 'web',
      endpoint: `https://push.test/${randomUUID()}`,
      p256dh: null,
      auth: null,
    });

    expect(error, 'a browser row was accepted with nothing to encrypt to').not.toBeNull();
  });

  it('refuses an app token carrying keys it cannot have', async () => {
    const { error } = await admin.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      kind: 'fcm',
      endpoint: `fcm-token-${randomUUID()}`,
      p256dh: 'a-key',
      auth: 'an-auth',
    });

    expect(error, 'an app token was accepted with browser keys on it').not.toBeNull();
  });

  it('calls a device a browser unless told otherwise', async () => {
    const endpoint = `https://push.test/${randomUUID()}`;
    await admin.from('push_subscriptions').insert({
      company_id: carrier.companyId,
      driver_id: carrier.fleet.driverId,
      endpoint,
      p256dh: 'a-key',
      auth: 'an-auth',
    });

    const { data } = await admin
      .from('push_subscriptions')
      .select('kind')
      .eq('endpoint', endpoint)
      .single();

    expect(data?.kind).toBe('web');
  });
});
