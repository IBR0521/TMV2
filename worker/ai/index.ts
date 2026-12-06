import { claudeReader } from './claude';
import type { Reader } from './reader';
import { standInReader } from './stand-in';

/**
 * Which reader this process has.
 *
 * A key in the environment means the real one. No key means the stand-in, said
 * out loud once at startup rather than discovered later from a draft that
 * bears no relation to the document it came from.
 */
let reader: Reader | undefined;
let announced = false;

export function documentReader(): Reader {
  if (reader === undefined) {
    const hasKey = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== '';
    reader = hasKey ? claudeReader() : standInReader();

    if (!announced) {
      announced = true;
      console.log(
        hasKey
          ? 'worker: documents are read by Claude'
          : 'worker: ANTHROPIC_API_KEY is not set, so documents get a stand-in draft',
      );
    }
  }
  return reader;
}

export { MODELS, READABLE_MAX_BYTES, whyUnreadable } from './reader';
export type { Reader, Reading, Source } from './reader';
