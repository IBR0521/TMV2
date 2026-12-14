import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * What a browser is allowed to call, checked against the catalogue rather
 * than against anybody's memory.
 *
 * CLAUDE.md rule 1: "No database function callable by authenticated users
 * takes a company_id argument." That rule is the difference between one
 * carrier's data staying theirs and a crafted request reaching another's, and
 * until now it was kept by remembering it. This keeps it instead.
 *
 * It reads pg_proc directly, which supabase-js cannot do, so it opens its own
 * connection. docs/build-plan.md, phase 8 item 11.
 */
loadEnv({ path: ['.env.local', '.env'] });

type Routine = { name: string; args: string; definer: boolean; callers: string[] };

let routines: Routine[] = [];
let client: Client;

beforeAll(async () => {
  const connectionString =
    process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

  client = new Client({ connectionString });
  await client.connect();

  const { rows } = await client.query<{
    name: string;
    args: string;
    definer: boolean;
    callers: string[] | null;
  }>(`
    select p.proname as name,
           pg_get_function_identity_arguments(p.oid) as args,
           p.prosecdef as definer,
           (
             select array_agg(r.rolname order by r.rolname)
             from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             join pg_roles r on r.oid = a.grantee
             where a.privilege_type = 'EXECUTE'
               and r.rolname in ('anon', 'authenticated')
           ) as callers
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  `);

  routines = rows.map((row) => ({ ...row, callers: row.callers ?? [] }));
}, 30_000);

afterAll(async () => {
  await client?.end();
});

const reachable = (): Routine[] => routines.filter((routine) => routine.callers.length > 0);

/**
 * Every function a signed-in browser can call, by name.
 *
 * This list is the one that matters, and it is here because the first version
 * of this file did not have it. That version checked for the shapes of a
 * mistake — a company_id argument, a trigger function, the policy writer —
 * and passed happily while the very next migration added a function that anon
 * and authenticated could both call, because Supabase grants EXECUTE on a new
 * function to both by default and the migration that was supposed to have
 * stopped that had only revoked PUBLIC.
 *
 * So: not the shapes. The set. A migration that opens a door has to come here
 * and say which door and why, which is the whole point of writing a list down.
 */
const AGREED: Record<string, string> = {
  auth_company_ids: 'Every RLS policy is built on it.',
  auth_driver_ids: 'The driver app policies are built on it.',
  auth_member_company_ids: 'Memberships, drivers included.',
  auth_user_id: 'Who is asking.',
  create_invoice_for_load: 'Invoicing a load: INVOKER, so RLS still decides.',
  question_settlement_line: 'A driver asking about one line of their pay.',
  request_fuel_match: 'The office asking for fuel to be matched up.',
  request_week_build: 'The office asking for a pay week to be built.',
  tm_accept_invitation: 'Accepting an invitation, for auth.uid() only.',
  tm_charge_words: 'What to call a charge with no description. Reads nothing.',
  tm_create_company_with_owner: 'Signup, and it refuses a null auth_user_id().',
  tm_rate_take: 'The rate limiter. Takes no subject, so only its caller pays.',
  tm_record_billing_event:
    'The Paddle letterbox. A webhook arrives with no session, and worker/ holds '
    + 'the only service-role key, so the route can do nothing but post the signed '
    + 'body here. It returns void, so a caller learns nothing — not even whether '
    + 'the event was new — and the worker checks the signature again before any '
    + 'of it reaches subscriptions.',
};

describe('what a browser can call', () => {
  it('found the functions to check', () => {
    expect(routines.length).toBeGreaterThan(20);
    expect(reachable().length).toBeGreaterThan(0);
  });

  /**
   * The rule itself. A function that takes the carrier as an argument is a
   * function that will one day be called with somebody else's.
   */
  it('takes no company id from the caller', () => {
    const offenders = reachable()
      .filter((routine) => /company_id/i.test(routine.args))
      .map((routine) => `${routine.name}(${routine.args})`);

    expect(offenders).toEqual([]);
  });

  /**
   * Trigger functions run as part of a statement on their table. Postgres
   * checks EXECUTE when the trigger is created, not when it fires, so there
   * is never a reason for a browser to hold it.
   */
  it('cannot call a trigger function by name', () => {
    const offenders = reachable()
      .filter((routine) => routine.name.startsWith('tm_tg_'))
      .map((routine) => routine.name);

    expect(offenders).toEqual([]);
  });

  /** The helper that writes RLS policies belongs to migrations alone. */
  it('cannot reach the policy writer, or the lists it is built from', () => {
    const plumbing = ['tm_apply_tenant_rls', 'tm_tenant_tables', 'tm_company_id_functions'];

    expect(reachable().filter((routine) => plumbing.includes(routine.name))).toEqual([]);
  });

  /**
   * Not a ban — three of these are how a driver asks about their pay and how
   * the office asks for a week to be built. It is a list, so that adding a
   * fourth is a decision somebody makes on purpose and a reviewer sees.
   */
  it('runs as the definer in only the places that were agreed', () => {
    const agreed = [
      'auth_company_ids',
      'auth_driver_ids',
      'auth_member_company_ids',
      'auth_user_id',
      'question_settlement_line',
      'request_fuel_match',
      'request_week_build',
      'tm_accept_invitation',
      'tm_create_company_with_owner',
      'tm_rate_take',
      'tm_record_billing_event',
    ];

    const found = reachable()
      .filter((routine) => routine.definer)
      .map((routine) => routine.name)
      .sort();

    expect(found).toEqual(agreed.sort());
  });

  /**
   * The list, against the catalogue. A function added by a later migration is
   * either on this list with a reason or it is not callable from a browser,
   * and there is no third option that does not fail here.
   */
  it('opens no door that is not on the list', () => {
    const open = reachable()
      .map((routine) => routine.name)
      .sort();

    expect(open).toEqual(Object.keys(AGREED).sort());
  });

  /**
   * anon is the role a browser holds before anybody signs in, and until Paddle
   * this list was empty: every policy in the database is `to authenticated`,
   * and no part of the app called an RPC before sign-in.
   *
   * The webhook is the one thing that genuinely cannot sign in. Paddle posts
   * to us with no session and never will have one, and worker/ holds the only
   * service-role key (CLAUDE.md), so the route has nothing to act under. The
   * letterbox is the narrowest door that works: it returns void, so a caller
   * cannot read anything or even learn whether the event was new; it stores
   * the post and nothing more; and the worker checks Paddle's signature again
   * before any of it reaches subscriptions.
   *
   * What the anon key buys is therefore the ability to put an unsigned row in
   * a table nobody can read. The function caps how many of those can be
   * waiting at once, because the anon key is public and the disk is not.
   *
   * One entry. A second one is a conversation, not an edit.
   */
  it('is shut to anyone who has not signed in, bar the letterbox', () => {
    const open = routines
      .filter((routine) => routine.callers.includes('anon'))
      .map((routine) => routine.name);

    expect(open).toEqual(['tm_record_billing_event']);
  });
});
