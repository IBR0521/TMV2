import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * The office follows its own company's events live, and nobody else's.
 *
 * Found by the owner on the live site, 22 December 2026: a driver's Arrived
 * reached the database but the office only saw it after a reload. Office
 * screens now subscribe to events over Realtime (app/(office)/_live). This
 * proves the table is published, that a subscriber hears its own company, and
 * that RLS keeps another carrier's events away even when the subscriber asks
 * for them by name.
 */
const admin: Db = adminDb();

let mine: Carrier;
let theirs: Carrier;
const channels: { db: Db; channel: RealtimeChannel }[] = [];

beforeAll(async () => {
  [mine, theirs] = await Promise.all([createCarrier(admin, 'Livemine'), createCarrier(admin, 'Livetheirs')]);
}, 120_000);

afterAll(async () => {
  await Promise.all(channels.map(({ db, channel }) => db.removeChannel(channel)));
});

/** Subscribe as this person to events with this filter; resolve once listening. */
async function listen(db: Db, companyId: string, heard: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const channel = db
      .channel(`test-events:${companyId}:${Math.random()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'events', filter: `company_id=eq.${companyId}` },
        (change) => heard.push((change.new as { type: string }).type),
      )
      .subscribe((status, problem) => {
        if (status === 'SUBSCRIBED') resolve();
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(problem ?? new Error(status));
      });
    channels.push({ db, channel });
  });
}

async function emit(companyId: string, type: string): Promise<void> {
  const { error } = await admin
    .from('events')
    .insert({ company_id: companyId, type, subject_type: 'test', actor_type: 'system' });
  if (error) throw new Error(`event: ${error.message}`);
}

async function until(check: () => boolean, ms = 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
}

describe('office screens following events', () => {
  it('hear their own company, and never another carrier', async () => {
    const own: string[] = [];
    const prying: string[] = [];

    await listen(mine.people.dispatcher.db, mine.companyId, own);
    // Asks for the other carrier's events by name: RLS must send nothing.
    await listen(mine.people.dispatcher.db, theirs.companyId, prying);
    // "Subscribed" comes back a moment before the server starts sending, so
    // knock until somebody answers: our own events, a few times if need be.
    await emit(theirs.companyId, 'test.theirs');
    for (let tries = 0; tries < 10 && !own.includes('test.mine'); tries += 1) {
      await emit(mine.companyId, 'test.mine');
      await until(() => own.includes('test.mine'), 1_000);
    }
    // And theirs once more, now that the subscription is certainly live.
    await emit(theirs.companyId, 'test.theirs');

    expect(own).toContain('test.mine');
    expect(own).not.toContain('test.theirs');

    // Long enough for theirs to have arrived, if it were going to.
    await new Promise((r) => setTimeout(r, 1_500));
    expect(own).not.toContain('test.theirs');
    expect(prying).toEqual([]);
  }, 30_000);
});
