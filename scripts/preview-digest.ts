import { config as loadEnv } from 'dotenv';
import { buildDigest } from '../src/domain/digest';
import { todayInZone } from '../src/server/clock';
import { serviceDb } from '../worker/db';
import { digestFor } from '../worker/tasks/send-weekly-digest';

/**
 * Print the Monday letter for a company, without sending it.
 *
 * `pnpm digest:preview "Redline Carriers"` — or with no name, every company
 * that has the digest switched on. Useful when the wording changes, and the
 * honest way to check what an owner will actually receive.
 *
 * It sends nothing and writes nothing: the "last sent" mark is untouched, so
 * the real job on Monday still goes out.
 */
loadEnv({ path: ['.env.local', '.env'] });

async function main(): Promise<void> {
  const wanted = process.argv[2];
  const db = serviceDb();

  let query = db
    .from('companies')
    .select('id, name, timezone, week_ends_on, weekly_digest')
    .is('archived_at', null)
    .eq('weekly_digest', true);

  if (wanted !== undefined) query = query.eq('name', wanted);

  const { data: companies, error } = await query;
  if (error) throw new Error(`companies: ${error.message}`);

  if (!companies || companies.length === 0) {
    console.log(
      wanted === undefined
        ? 'No company has the digest switched on.'
        : `No company called "${wanted}" with the digest switched on.`,
    );
    return;
  }

  for (const company of companies) {
    const gathered = await digestFor(
      { id: company.id, name: company.name, weekEndsOn: company.week_ends_on },
      todayInZone(company.timezone),
    );

    if (gathered === null) {
      console.log(`${company.name}: no active owner to write to.\n`);
      continue;
    }

    const letter = buildDigest(gathered.facts);

    console.log('='.repeat(72));
    console.log(`To:      ${gathered.addresses.join(', ')}`);
    console.log(`Subject: ${letter.subject}`);
    console.log('='.repeat(72));
    console.log(letter.body);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
