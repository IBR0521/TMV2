/**
 * What the RLS tests need: an admin client to set two carriers up with, and a
 * signed-in client per person to prove what each of them can and cannot reach.
 *
 * Tests are the one place besides worker/ and the seed script that may hold the
 * service-role key; tests/actions pins that allowlist down.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';
import type { Database } from '@/server/db/database.types';
import type { Role } from '@/domain/roles';

loadEnv({ path: ['.env.local', '.env'] });

export type Db = SupabaseClient<Database>;

const PASSWORD = 'truckmates-test-password';

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Start the local stack first: pnpm db:start && pnpm db:env.`,
    );
  }
  return value;
}

export function adminDb(): Db {
  return createClient<Database>(env('NEXT_PUBLIC_SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function anonDb(): Db {
  return createClient<Database>(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Person = { email: string; role: Role; db: Db; userId: string };

export type Carrier = {
  name: string;
  companyId: string;
  people: Record<Role, Person>;
  /** Phase 2: the two driver rows in the fixture — the signed-in one and a colleague. */
  fleet: { driverId: string; colleagueDriverId: string };
};

export async function createAccount(admin: Db, email: string, name: string): Promise<void> {
  const { error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { name },
  });
  if (error) throw new Error(`create ${email}: ${error.message}`);
}

export async function signIn(email: string): Promise<Db> {
  const db = anonDb();
  const { error } = await db.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return db;
}

export async function profileId(db: Db): Promise<string> {
  const { data, error } = await db.from('users').select('id').limit(1).single();
  if (error) throw new Error(`profile: ${error.message}`);
  return data.id;
}

/**
 * A whole carrier, created the way a real one is: the owner signs up and
 * invites the rest, each of whom accepts. Names are unique per run so tests
 * never collide with the seed or with each other.
 */
export async function createCarrier(admin: Db, label: string): Promise<Carrier> {
  const tag = randomUUID().slice(0, 8);
  const name = `${label} ${tag}`;
  const roles: Role[] = ['owner', 'dispatcher', 'accounting', 'driver'];

  const emails = Object.fromEntries(
    roles.map((role) => [role, `${role}-${tag}@${label.toLowerCase()}.test`]),
  ) as Record<Role, string>;

  for (const role of roles) {
    await createAccount(admin, emails[role], `${label} ${role}`);
  }

  const ownerDb = await signIn(emails.owner);
  const { data: companyId, error } = await ownerDb.rpc('tm_create_company_with_owner', {
    p_name: name,
    p_mc_number: `MC${tag}`,
    p_dot_number: '',
    p_timezone: 'America/Chicago',
  });
  if (error) throw new Error(`create ${name}: ${error.message}`);

  const people = {} as Record<Role, Person>;
  people.owner = { email: emails.owner, role: 'owner', db: ownerDb, userId: await profileId(ownerDb) };

  // The driver row the driver login is invited as, the way Fleet invites one.
  // An invitation without it now makes a driver row of its own on accept
  // (20261215000100), which would leave the fixture with a stray driver.
  const fixtureDriver = await admin
    .from('drivers')
    .insert({ company_id: companyId as string, name: 'Fixture Driver' })
    .select('id')
    .single();
  if (fixtureDriver.error) throw new Error(`driver: ${fixtureDriver.error.message}`);

  for (const role of roles.filter((r) => r !== 'owner')) {
    const token = randomBytes(32).toString('base64url');
    const invite = await ownerDb.from('invitations').insert({
      company_id: companyId as string,
      email: emails[role],
      role,
      token,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      driver_id: role === 'driver' ? fixtureDriver.data.id : null,
    });
    if (invite.error) throw new Error(`invite ${role}: ${invite.error.message}`);

    const db = await signIn(emails[role]);
    const accepted = await db.rpc('tm_accept_invitation', { p_token: token });
    if (accepted.error) throw new Error(`accept ${role}: ${accepted.error.message}`);

    people[role] = { email: emails[role], role, db, userId: await profileId(db) };
  }

  const fleet = await fillEveryTenantTable(admin, ownerDb, companyId as string, fixtureDriver.data.id);

  // From phase 2 a driver login points at a driver row, and the narrow driver
  // policies key off that link. Without it those policies match nothing and a
  // test that passes proves nothing.
  const link = await admin
    .from('memberships')
    .update({ driver_id: fleet.driverId })
    .eq('company_id', companyId as string)
    .eq('user_id', people.driver.userId);
  if (link.error) throw new Error(`link driver: ${link.error.message}`);

  return { name, companyId: companyId as string, people, fleet };
}

/**
 * Puts one row in every tenant table, so the isolation sweep has something to
 * fail at in each of them. Signup already covers companies, memberships,
 * subscriptions, number_sequences, audit_log and invitations; these are the
 * rest. The worker writes suggestions in life, the admin client here.
 */
async function fillEveryTenantTable(
  admin: Db,
  ownerDb: Db,
  companyId: string,
  /** The driver row the driver login was invited as. */
  driverId: string,
): Promise<{ driverId: string; colleagueDriverId: string }> {
  const ping = await ownerDb
    .from('automation_test_pings')
    .insert({ company_id: companyId, note: 'fixture' })
    .select('id')
    .single();
  if (ping.error) throw new Error(`ping: ${ping.error.message}`);

  // Phase 2. Two drivers and a customer go in first: the compliance documents
  // and the contact hang off them with composite keys, so they need real ids.
  // Two drivers, not one, because "a driver reads its own paperwork" is only
  // proved by a colleague's row it must not reach.
  const driver = { data: { id: driverId } };

  const colleague = await admin
    .from('drivers')
    .insert({ company_id: companyId, name: 'Fixture Colleague' })
    .select('id')
    .single();
  if (colleague.error) throw new Error(`colleague: ${colleague.error.message}`);

  const customer = await admin
    .from('customers')
    .insert({ company_id: companyId, name: 'Fixture Broker' })
    .select('id')
    .single();
  if (customer.error) throw new Error(`customer: ${customer.error.message}`);

  // A truck with an id of its own: the maintenance rows hang off it with a
  // composite key, so it cannot go in with the rest of the master data below.
  const truck = await admin
    .from('trucks')
    .insert({ company_id: companyId, unit_number: '900' })
    .select('id')
    .single();
  if (truck.error) throw new Error(`truck: ${truck.error.message}`);

  // Phase 3. A draft load with a stop, a charge, state miles and a document,
  // so the isolation sweep has something to aim at in each of them.
  const load = await admin
    .from('loads')
    .insert({ company_id: companyId, load_number: 'FIXTURE-1', status: 'draft' })
    .select('id')
    .single();
  if (load.error) throw new Error(`load: ${load.error.message}`);

  const fixtureFile = await admin
    .from('files')
    .insert({
      company_id: companyId,
      storage_path: `${companyId}/fixture-document.pdf`,
      mime: 'application/pdf',
      size_bytes: 2048,
    })
    .select('id')
    .single();
  if (fixtureFile.error) throw new Error(`document file: ${fixtureFile.error.message}`);

  // Phase 5a. An invoice with a line, and a payment split against it: the
  // sweep needs a row in every table, and these four only make sense together.
  const invoice = await admin
    .from('invoices')
    .insert({
      company_id: companyId,
      invoice_number: 'FIXTURE-1',
      customer_id: customer.data.id,
      due_on: '2027-01-31',
      subtotal_cents: 250_000,
      tax_cents: 0,
      total_cents: 250_000,
    })
    .select('id')
    .single();
  if (invoice.error) throw new Error(`invoice: ${invoice.error.message}`);

  // Phase 5b. A factor, and this invoice sitting with it.
  const factor = await admin
    .from('factoring_companies')
    .insert({
      company_id: companyId,
      name: 'Fixture Factoring',
      submission_email: 'funding@fixture.test',
    })
    .select('id')
    .single();
  if (factor.error) throw new Error(`factor: ${factor.error.message}`);

  const payment = await admin
    .from('payments')
    .insert({
      company_id: companyId,
      customer_id: customer.data.id,
      amount_cents: 100_000,
      received_on: '2026-12-01',
      reference: 'FIXTURE-CHECK',
    })
    .select('id')
    .single();
  if (payment.error) throw new Error(`payment: ${payment.error.message}`);

  // Phase 6a. A pay profile, a deduction, an advance, and one settlement with
  // a line on it: the sweep needs a row in every table.
  const settlement = await admin
    .from('settlements')
    .insert({
      company_id: companyId,
      settlement_number: 'FIXTURE-S1',
      driver_id: driver.data.id,
      period_start: '2026-11-23',
      period_end: '2026-11-29',
      gross_cents: 120_000,
      deductions_cents: 20_000,
      net_cents: 100_000,
    })
    .select('id')
    .single();
  if (settlement.error) throw new Error(`settlement: ${settlement.error.message}`);

  // Phase 7a. A cost, a tank of fuel and a quarter's return: the sweep needs
  // a row in every table.
  const rows = await Promise.all([
    admin.from('expenses').insert({
      company_id: companyId,
      category: 'tolls',
      spent_on: '2026-11-20',
      amount_cents: 4_280,
      vendor: 'Fixture Turnpike',
      load_id: load.data.id,
    }),
    admin.from('fuel_purchases').insert({
      company_id: companyId,
      bought_on: '2026-11-20',
      state: 'TN',
      gallons: 118.432,
      amount_cents: 42_900,
      load_id: load.data.id,
      source: 'manual',
      reference: `FIXTURE-FUEL-${companyId}`,
    }),
    admin.from('ifta_reports').insert({
      company_id: companyId,
      year: 2026,
      quarter: 3,
      lines: [],
    }),
    admin.from('pay_profiles').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      basis: 'per_mile',
      rate_cents: 60,
      effective_from: '2026-01-01',
    }),
    admin.from('recurring_deductions').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      kind: 'insurance',
      description: 'Occupational accident',
      amount_cents: 4_500,
      starts_on: '2026-01-01',
    }),
    admin.from('driver_advances').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      paid_on: '2026-11-25',
      amount_cents: 30_000,
      note: 'Fixture advance',
    }),
    admin.from('settlement_lines').insert({
      company_id: companyId,
      settlement_id: settlement.data.id,
      kind: 'earning',
      load_id: load.data.id,
      description: 'Fixture week',
      amount_cents: 120_000,
    }),
    admin.from('invoice_lines').insert({
      company_id: companyId,
      invoice_id: invoice.data.id,
      load_id: load.data.id,
      kind: 'linehaul',
      description: 'Linehaul',
      amount_cents: 250_000,
    }),
    admin.from('factoring_submissions').insert({
      company_id: companyId,
      invoice_id: invoice.data.id,
      factoring_company_id: factor.data.id,
      advance_cents: 225_000,
      reserve_cents: 25_000,
      fee_cents: 7_500,
    }),
    admin.from('payment_allocations').insert({
      company_id: companyId,
      payment_id: payment.data.id,
      invoice_id: invoice.data.id,
      amount_cents: 100_000,
    }),
    admin.from('suggestions').insert({
      company_id: companyId,
      type: 'test.ping',
      title: 'A test event arrived',
      dedupe_key: `fixture:${companyId}`,
      action_name: 'acknowledge',
    }),
    admin.from('automation_settings').insert({
      company_id: companyId,
      rule_key: 'test.ping.acknowledge',
      mode: 'suggest',
    }),
    admin.from('ai_usage').insert({
      company_id: companyId,
      month: `${new Date().toISOString().slice(0, 7)}-01`,
      documents: 1,
    }),
    admin.from('files').insert({
      company_id: companyId,
      storage_path: `${companyId}/fixture.pdf`,
      mime: 'application/pdf',
      size_bytes: 1024,
    }),
    admin.from('trailers').insert({ company_id: companyId, unit_number: 'T900' }),
    // Phase 8a. Something that comes round again, and something that was
    // done about it.
    admin.from('maintenance_schedules').insert({
      company_id: companyId,
      unit_type: 'truck',
      truck_id: truck.data.id,
      task: 'Oil change',
      interval_miles: 25_000,
      last_done_odometer: 500_000,
    }),
    admin.from('work_orders').insert({
      company_id: companyId,
      unit_type: 'truck',
      truck_id: truck.data.id,
      description: 'Fixture brake job',
      vendor: 'Fixture Truck Centre',
      cost_cents: 86_000,
      opened_on: '2026-11-24',
    }),
    admin.from('facilities').insert({
      company_id: companyId,
      name: 'Fixture Dock',
      address: '1 Main Street, Dallas, TX 75201',
    }),
    // Phase 9a. Somewhere the truck has been, so the isolation sweep has a
    // position to try to reach across the fence for.
    admin.from('driver_positions').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      at: '2026-12-13T08:00:00Z',
      lat: 32.7767,
      lng: -96.797,
      accuracy_m: 12,
    }),
    admin.from('compliance_documents').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      kind: 'cdl',
      expires_on: '2027-06-30',
    }),
    admin.from('compliance_documents').insert({
      company_id: companyId,
      driver_id: colleague.data.id,
      kind: 'medical',
      expires_on: '2027-03-31',
    }),
    admin.from('customer_contacts').insert({
      company_id: companyId,
      customer_id: customer.data.id,
      name: 'Fixture Contact',
    }),
    admin.from('import_mappings').insert({
      company_id: companyId,
      kind: 'trucks',
      columns: { 'Unit #': 'unit_number' },
    }),
    admin.from('load_stops').insert({
      company_id: companyId,
      load_id: load.data.id,
      seq: 1,
      type: 'pickup',
    }),
    admin.from('load_charges').insert({
      company_id: companyId,
      load_id: load.data.id,
      kind: 'linehaul',
      amount_cents: 250_000,
    }),
    admin.from('load_state_miles').insert({
      company_id: companyId,
      load_id: load.data.id,
      state: 'TX',
      miles: 120,
    }),
    admin.from('documents').insert({
      company_id: companyId,
      file_id: fixtureFile.data.id,
      kind: 'rate_con',
      load_id: load.data.id,
    }),
    admin.from('check_calls').insert({
      company_id: companyId,
      load_id: load.data.id,
      location: 'Fixture, somewhere on the interstate',
    }),
    // Phase 4c. A device a driver has turned alerts on for. The endpoint is
    // unique everywhere, so it carries the company id to keep two carriers'
    // fixtures apart.
    admin.from('push_subscriptions').insert({
      company_id: companyId,
      driver_id: driver.data.id,
      endpoint: `https://push.example.test/${companyId}`,
      p256dh: 'fixture-p256dh',
      auth: 'fixture-auth',
    }),
    // Phase 4a. The id is normally made by the phone, so the fixture makes one
    // too rather than letting the database default it.
    admin.from('driver_facts').insert({
      id: randomUUID(),
      company_id: companyId,
      driver_id: driver.data.id,
      load_id: load.data.id,
      kind: 'arrived',
      happened_at: '2026-11-20T14:00:00Z',
    }),
  ]);

  for (const row of rows) {
    if (row.error) throw new Error(`fixture row: ${row.error.message}`);
  }

  return { driverId: driver.data.id, colleagueDriverId: colleague.data.id };
}

/** Every table in public that carries a company_id: the RLS sweep's subjects. */
export async function tenantTables(admin: Db): Promise<string[]> {
  const { data, error } = await admin.rpc('tm_tenant_tables');
  if (error || !data) {
    throw new Error(
      `tm_tenant_tables() is missing or failed (${error?.message ?? 'no rows'}). ` +
        'It is created by a migration and is what makes new tables covered automatically.',
    );
  }
  return data.map((row) => row.table_name);
}
