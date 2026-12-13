import { claudeReader } from './claude';
import type { Reader } from './reader';
import { standInReader } from './stand-in';

/**
 * Which reader this process has.
 *
 * A key in the environment means the real one. No key means the stand-in, said
 * out loud once at startup rather than discovered later from a draft that
 * bears no relation to the document it came from.
 *
 * With one refusal: a real key pointed at a database on this machine is not
 * used. Every end-to-end run uploads rate cons, and with a key lying in
 * .env.local each of those became a real call on somebody's card — a bill
 * that arrives weeks later with no clue which afternoon of testing caused it.
 * That had been happening here: twelve real reads against a local database,
 * about a dollar, none of them for anything a person ever looked at.
 *
 * The stand-in exists exactly so a laptop can exercise the whole pipe for
 * nothing. READ_FOR_REAL=1 overrides this for the rare deliberate test.
 */
function pointedAtThisMachine(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  return url.includes('localhost') || url.includes('127.0.0.1');
}

let reader: Reader | undefined;
let announced = false;

export function documentReader(): Reader {
  if (reader === undefined) {
    const hasKey = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== '';
    const held = hasKey && pointedAtThisMachine() && process.env.READ_FOR_REAL !== '1';
    const real = hasKey && !held;

    reader = real ? claudeReader() : standInReader();

    if (!announced) {
      announced = true;
      console.log(
        held
          ? 'worker: a key is set but the database is on this machine, so documents get a '
            + 'stand-in draft and nothing is charged (READ_FOR_REAL=1 to override)'
          : real
            ? 'worker: documents are read by Claude'
            : 'worker: ANTHROPIC_API_KEY is not set, so documents get a stand-in draft',
      );
    }
  }
  return reader;
}

export { MODELS, READABLE_MAX_BYTES, whyUnreadable } from './reader';
export type { Reader, Reading, Source } from './reader';
