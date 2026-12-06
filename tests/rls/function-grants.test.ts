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
    ];

    const found = reachable()
      .filter((routine) => routine.definer)
      .map((routine) => routine.name)
      .sort();

    expect(found).toEqual(agreed.sort());
  });
});
