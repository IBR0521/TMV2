import { beforeAll, describe, expect, it } from 'vitest';
import { signPaddleBody } from '@/domain/paddle-signature';
import { adminDb, anonDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The Paddle letterbox, from the outside.
 *
 * billing_events is the one table in the schema a stranger can write to, so
 * it is worth proving exactly what that buys them: a row in a table nobody
 * can read, which changes nothing until the worker has checked Paddle's
 * signature over it.
 */
const admin: Db = adminDb();
const anon: Db = anonDb();

let alpha: Carrier;

beforeAll(async () => {
  alpha = await createCarrier(admin, 'billing-letterbox');
}, 60_000);

const post = async (eventId: string, body: string) =>
  anon.rpc('tm_record_billing_event', {
    p_event_id: eventId,
    p_event_type: 'subscription.created',
    p_occurred_at: new Date().toISOString(),
    p_raw_body: body,
    p_signature: signPaddleBody(body, 'a secret the test knows', new Date()),
  });

describe('a stranger with the anon key', () => {
  it('can post an event, because Paddle has no session and never will', async () => {
    const { error } = await post('evt_letterbox_1', '{"event_id":"evt_letterbox_1"}');
    expect(error).toBeNull();
  });

  it('learns nothing by doing it', async () => {
    // The function returns void on purpose: not whether the event was new,
    // not whose it is, nothing.
    const { data } = await post('evt_letterbox_1', '{"event_id":"evt_letterbox_1"}');
    expect(data).toBeNull();
  });

  it('cannot read a single row back', async () => {
    const { data, error } = await anon.from('billing_events').select('event_id');
    expect(data ?? []).toEqual([]);
    expect(error).not.toBeNull();
  });

  it('cannot write the table directly', async () => {
    const { error } = await anon.from('billing_events').insert({
      event_id: 'evt_direct',
      event_type: 'subscription.created',
      occurred_at: new Date().toISOString(),
      raw_body: '{}',
      signature: 'nope',
      payload: {},
    });

    expect(error).not.toBeNull();
  });
});

describe('a signed-in owner', () => {
  it('cannot read it either', async () => {
    // A payload carries an email address and the last four digits of a card.
    // No carrier has any business reading another's, and none needs its own:
    // the Plan screen reads subscriptions, not this.
    const { data, error } = await alpha.people.owner.db.from('billing_events').select('event_id');
    expect(data ?? []).toEqual([]);
    expect(error).not.toBeNull();
  });

  it('cannot write it', async () => {
    const { error } = await alpha.people.owner.db.from('billing_events').insert({
      event_id: 'evt_owner',
      event_type: 'subscription.created',
      occurred_at: new Date().toISOString(),
      raw_body: '{}',
      signature: 'nope',
      payload: {},
    });

    expect(error).not.toBeNull();
  });
});

describe('a repeat', () => {
  it('is dropped, which is how Paddle retries arrive', async () => {
    const body = '{"event_id":"evt_letterbox_repeat"}';
    await post('evt_letterbox_repeat', body);
    await post('evt_letterbox_repeat', body);
    await post('evt_letterbox_repeat', body);

    const { count } = await admin
      .from('billing_events')
      .select('event_id', { count: 'exact', head: true })
      .eq('event_id', 'evt_letterbox_repeat');

    expect(count).toBe(1);
  });

  it('cannot overwrite what is already stored', async () => {
    // on conflict do nothing, not do update: a retry must not be able to
    // rewrite the body the first post was signed over.
    const first = '{"event_id":"evt_letterbox_fixed","status":"active"}';
    await post('evt_letterbox_fixed', first);
    await post('evt_letterbox_fixed', '{"event_id":"evt_letterbox_fixed","status":"canceled"}');

    const { data } = await admin
      .from('billing_events')
      .select('raw_body')
      .eq('event_id', 'evt_letterbox_fixed')
      .single();

    expect(data?.raw_body).toBe(first);
  });
});
