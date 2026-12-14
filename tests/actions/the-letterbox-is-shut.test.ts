import { describe, expect, it, vi } from 'vitest';
import { signPaddleBody } from '@/domain/paddle-signature';

/**
 * The webhook route, from the outside, with no Paddle account involved.
 *
 * What this is really checking is that the endpoint cannot be talked into
 * anything. A plan is the difference between a carrier working and a carrier
 * locked out, and the only thing standing between the two is a signature.
 */
const SECRET = 'pdl_ntfset_01_a_test_secret';

vi.stubEnv('PADDLE_WEBHOOK_SECRET', SECRET);
vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');

const stored: Record<string, unknown>[] = [];

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      stored.push({ name, ...args });
      return Promise.resolve({ error: null });
    },
  }),
}));

const { POST } = await import('@/../app/api/webhooks/paddle/route');

const body = (eventId: string, type = 'subscription.created'): string =>
  JSON.stringify({
    event_id: eventId,
    event_type: type,
    occurred_at: new Date().toISOString(),
    data: { id: 'sub_01', status: 'active' },
  });

const post = (raw: string, signature: string | null): Promise<Response> =>
  POST(
    new Request('https://example.test/api/webhooks/paddle', {
      method: 'POST',
      body: raw,
      headers: signature === null ? {} : { 'paddle-signature': signature },
    }),
  );

describe('a post that is signed by Paddle', () => {
  it('is stored', async () => {
    stored.length = 0;
    const raw = body('evt_good');
    const response = await post(raw, signPaddleBody(raw, SECRET, new Date()));

    expect(response.status).toBe(200);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.name).toBe('tm_record_billing_event');
  });

  it('is stored as the exact bytes that were signed', async () => {
    // Not re-serialised. Paddle signs the body, so JSON.parse followed by
    // JSON.stringify produces something the signature no longer covers, and
    // the worker would refuse every event.
    stored.length = 0;
    const raw = body('evt_bytes');
    await post(raw, signPaddleBody(raw, SECRET, new Date()));

    expect(stored[0]?.p_raw_body).toBe(raw);
  });
});

describe('a post that is not', () => {
  it('is refused when it carries no signature at all', async () => {
    stored.length = 0;
    const response = await post(body('evt_none'), null);

    expect(response.status).toBe(403);
    expect(stored).toHaveLength(0);
  });

  it('is refused when the body was edited after signing', async () => {
    // The attack this endpoint exists to stop: take a real notification and
    // change whose subscription it is about.
    stored.length = 0;
    const raw = body('evt_tamper');
    const signature = signPaddleBody(raw, SECRET, new Date());
    const edited = raw.replace('sub_01', 'sub_somebody_else');

    const response = await post(edited, signature);

    expect(response.status).toBe(403);
    expect(stored).toHaveLength(0);
  });

  it('is refused when it is signed with the wrong secret', async () => {
    stored.length = 0;
    const raw = body('evt_wrong_key');
    const response = await post(raw, signPaddleBody(raw, 'not the secret', new Date()));

    expect(response.status).toBe(403);
    expect(stored).toHaveLength(0);
  });

  it('says nothing about why', async () => {
    // An endpoint that explains which part of a signature failed is an
    // endpoint that helps somebody work out how to pass it.
    const raw = body('evt_quiet');
    const response = await post(raw, signPaddleBody(raw, 'not the secret', new Date()));
    const said = (await response.json()) as Record<string, unknown>;

    expect(Object.keys(said)).toEqual(['refused']);
  });
});

describe('a post that is signed but makes no sense', () => {
  it('is refused without asking Paddle to try again', async () => {
    // 400, not 500: Paddle retries a 500 for hours, and a body we cannot read
    // will not read any better the fourth time.
    stored.length = 0;
    const raw = 'not json at all';
    const response = await post(raw, signPaddleBody(raw, SECRET, new Date()));

    expect(response.status).toBe(400);
    expect(stored).toHaveLength(0);
  });

  it('is refused when the time on it cannot be read', async () => {
    stored.length = 0;
    const raw = JSON.stringify({
      event_id: 'evt_no_time',
      event_type: 'subscription.created',
      occurred_at: 'the fourteenth',
    });

    const response = await post(raw, signPaddleBody(raw, SECRET, new Date()));

    expect(response.status).toBe(400);
    expect(stored).toHaveLength(0);
  });
});
