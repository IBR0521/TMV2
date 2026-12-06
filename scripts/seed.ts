/**
 * Two demo carriers with a person in every role, so that development and the
 * RLS tests always have two tenants to prove isolation against.
 *
 * Local databases only: it refuses to run against anything that is not
 * 127.0.0.1 or localhost.
 *
 *   pnpm db:start && pnpm db:env && pnpm db:seed
 */
import { config as loadEnv } from 'dotenv';
import { clients, isLocal, provision, type DemoCompany } from './lib/provision';
import { ALPHA_FLEET, BETA_FLEET, seedFleet, type FleetSeed } from './lib/demo-fleet';
import { seedFullCarrier } from './lib/demo-carrier';
import { seedCosts } from './lib/demo-costs';
import { ALPHA_LOADS, seedLoads } from './lib/demo-loads';

loadEnv({ path: ['.env.local', '.env'] });

const PASSWORD = 'truckmates-demo';

const COMPANIES: DemoCompany[] = [
  {
    name: 'Alpha Freight',
    mcNumber: 'MC123456',
    dotNumber: '1000001',
    timezone: 'America/Chicago',
    people: [
      { name: 'Ann Alvarez', email: 'owner@alpha.test', role: 'owner' },
      { name: 'Dan Dixon', email: 'dispatcher@alpha.test', role: 'dispatcher' },
      { name: 'Amy Chen', email: 'accounting@alpha.test', role: 'accounting' },
      { name: 'Dee Baker', email: 'driver@alpha.test', role: 'driver' },
    ],
  },
  {
    // The one to look at: a carrier with ten weeks of trading behind it.
    name: 'Redline Carriers',
    mcNumber: 'MC778420',
    dotNumber: '3114877',
    timezone: 'America/Chicago',
    people: [
      { name: 'Steve Rahmat', email: 'owner@redline.test', role: 'owner' },
      { name: 'Priya Nair', email: 'dispatcher@redline.test', role: 'dispatcher' },
      { name: 'Hal Jensen', email: 'accounting@redline.test', role: 'accounting' },
      { name: 'Marcus Hill', email: 'driver@redline.test', role: 'driver' },
    ],
  },
  {
    name: 'Beta Logistics',
    mcNumber: 'MC654321',
    dotNumber: '2000002',
    timezone: 'America/New_York',
    people: [
      { name: 'Ben Brooks', email: 'owner@beta.test', role: 'owner' },
      { name: 'Dana Ortiz', email: 'dispatcher@beta.test', role: 'dispatcher' },
      { name: 'Alan Reed', email: 'accounting@beta.test', role: 'accounting' },
      { name: 'Dom Price', email: 'driver@beta.test', role: 'driver' },
    ],
  },
];

async function main(): Promise<void> {
  const c = clients();

  if (!isLocal(c.url)) {
    console.error(`seed: refusing to touch ${c.url}. The seed is for local databases only.`);
    process.exit(1);
  }

  const fleets: Record<string, FleetSeed> = {
    'Alpha Freight': ALPHA_FLEET,
    'Beta Logistics': BETA_FLEET,
  };

  for (const company of COMPANIES) {
    const { companyId, created } = await provision(c, company, PASSWORD);
    console.log(
      `seed: ${created ? 'created' : 'already there'} ${company.name} (${companyId}) ` +
        `with ${company.people.length} people`,
    );

    const fleet = fleets[company.name];
    if (fleet !== undefined) {
      const { added } = await seedFleet(c, companyId, fleet);
      console.log(
        `seed: ${added ? 'added' : 'already there'} ${company.name} fleet — ` +
          `${fleet.drivers.length} drivers, ${fleet.trucks.length} trucks, ` +
          `${fleet.trailers.length} trailers, ${fleet.customers.length} customers, ` +
          `${fleet.facilities.length} facilities`,
      );
    }

    // Loads only for Alpha: Beta exists to prove isolation, not to be read.
    if (company.name === 'Alpha Freight') {
      const { added } = await seedLoads(c, companyId, ALPHA_LOADS);
      console.log(
        added === 0
          ? 'seed: Alpha Freight loads already there'
          : `seed: added ${added} Alpha Freight loads with their stops and charges`,
      );

      const costs = await seedCosts(c, companyId);
      console.log(
        costs.added
          ? 'seed: added a quarter of fuel, a few expenses and the miles by state'
          : 'seed: Alpha Freight costs already there',
      );
    }

    // Redline is the carrier to look at: ten weeks of loads, the paperwork,
    // the invoices, the money back, the pay that went out and what it cost.
    if (company.name === 'Redline Carriers') {
      const built = await seedFullCarrier(c, companyId);
      console.log(
        built === null
          ? 'seed: Redline Carriers already trading'
          : `seed: Redline Carriers — ${built.loads} loads, ${built.invoices} invoices, `
            + `${built.settlements} settlements, ${built.purchases} tanks of fuel, `
            + `${built.shop} work orders, ${built.documents} documents`,
      );
    }
  }

  console.log(`seed: every demo account uses the password "${PASSWORD}"`);
}

main().catch((error: unknown) => {
  console.error('seed: failed', error);
  process.exit(1);
});
