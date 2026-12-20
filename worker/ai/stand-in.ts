import { createHash } from 'node:crypto';
import type { PhotoVerdict } from '../../src/domain/photo';
import type { RateConDraft } from '../../src/domain/rate-con';
import type { ReceiptDraft } from '../../src/domain/receipt';
import type { Look, Reader, Reading, ReceiptReading, Source } from './reader';

/**
 * A reader for a laptop with no API key.
 *
 * It does not read the document. It cannot: that is the whole job of the other
 * reader. What it does is answer in exactly the shape a real reading has, so
 * the quota, the validation, the matching, the review screen and the automation
 * card can all be built and used before anyone signs up for anything.
 *
 * There are three answers, one for each path the pipeline has: a clean reading,
 * a reading with a field nobody is sure of, and a reading whose charges do not
 * add up and is therefore refused. A document can ask for one by carrying the
 * marker "TM-STANDIN:question" in its text, which is how the end-to-end tests
 * say which path they are testing. Anything else — a real rate con somebody
 * drops in while trying the screens out — is decided by the file's own hash, so
 * the same document always gives the same draft and a screen being worked on
 * does not change under you between page loads.
 *
 * It writes "stand-in" into documents.extracted_by, and every screen that
 * shows a draft says so in words. A made-up draft that looks like a reading of
 * the carrier's own paperwork would be the worst bug in TruckMates, so it is
 * labelled at the source rather than remembered about later.
 */
const CLEAN: RateConDraft = {
  brokerName: 'Northline Logistics',
  brokerMcNumber: '883102',
  brokerRef: 'NL-774120',
  totalRateCents: 271_200,
  charges: [
    { kind: 'linehaul', description: null, amountCents: 252_000 },
    { kind: 'fuel_surcharge', description: null, amountCents: 19_200 },
  ],
  stops: [
    {
      type: 'pickup',
      name: 'Memphis Rail Yard',
      address: '2345 Channel Avenue',
      city: 'Memphis',
      state: 'TN',
      zip: '38113',
      apptStart: 'D+1T08:00',
      apptEnd: 'D+1T10:00',
      reference: 'PO 44182',
    },
    {
      type: 'delivery',
      name: 'Atlanta Crossdock',
      address: '1890 Fulton Industrial Boulevard',
      city: 'Atlanta',
      state: 'GA',
      zip: '30336',
      apptStart: 'D+2T13:00',
      apptEnd: 'D+2T15:00',
      reference: null,
    },
  ],
  totalMiles: 390,
  uncertain: [],
};

/** The usual case: most of it read, one window nobody would swear to. */
const WITH_A_QUESTION: RateConDraft = {
  ...CLEAN,
  brokerName: 'Pelham Freight Brokers',
  brokerMcNumber: '611904',
  brokerRef: null,
  totalRateCents: 185_000,
  charges: [{ kind: 'linehaul', description: null, amountCents: 185_000 }],
  stops: [
    { ...CLEAN.stops[0]!, name: 'Birmingham Steel', city: 'Birmingham', state: 'AL', zip: '35206' },
    {
      ...CLEAN.stops[1]!,
      name: 'Nashville DC',
      city: 'Nashville',
      state: 'TN',
      zip: '37210',
      apptStart: null,
      apptEnd: null,
    },
  ],
  totalMiles: 191,
  uncertain: ['stops.1.apptStart'],
};

/** The refusal: the lines do not come to the printed total, so nobody saves it. */
const DOES_NOT_ADD_UP: RateConDraft = {
  ...CLEAN,
  brokerName: 'Gulf Lane Transport Services',
  brokerMcNumber: '420881',
  brokerRef: 'GL-20918',
  totalRateCents: 240_000,
  charges: [
    { kind: 'linehaul', description: null, amountCents: 198_000 },
    { kind: 'fuel_surcharge', description: null, amountCents: 24_000 },
  ],
  // A delivery date printed with no time, the way most rate cons print it:
  // the reader keeps it as the whole day (wholeDayWindow), not as nothing.
  stops: [CLEAN.stops[0]!, { ...CLEAN.stops[1]!, apptStart: 'D+2T00:00', apptEnd: 'D+2T23:59' }],
  totalMiles: 612,
  uncertain: [],
};

const DRAFTS: readonly RateConDraft[] = [CLEAN, WITH_A_QUESTION, DOES_NOT_ADD_UP];

const ASKED_FOR: Record<string, RateConDraft> = {
  clean: CLEAN,
  question: WITH_A_QUESTION,
  mismatch: DOES_NOT_ADD_UP,
};

/**
 * Turn the templates' "D+1T08:00" into a real appointment, counted from
 * today.
 *
 * The dates used to be written out — 1 and 2 December 2026, the week this
 * was built — and a rate con is for a run that has not happened yet. Once
 * those days passed, the load landed behind the dispatch board's four-day
 * window, so it never reached the "needs a driver" list and the two driver
 * end-to-end tests waited for an Assign button that was never going to come.
 * They had passed every day until they didn't.
 *
 * Counted when the draft is handed over rather than when this module loads,
 * because the worker is a long-running process and would otherwise serve
 * yesterday's dates after midnight.
 */
function onDay(slot: string | null): string | null {
  if (slot === null) return null;

  const offset = slot.match(/^D\+(\d+)T(.+)$/);
  if (offset === null) return slot;

  const when = new Date();
  when.setUTCDate(when.getUTCDate() + Number(offset[1]));

  return `${when.toISOString().slice(0, 10)}T${offset[2]!}`;
}

function dated(draft: RateConDraft): RateConDraft {
  return {
    ...draft,
    stops: draft.stops.map((stop) => ({
      ...stop,
      apptStart: onDay(stop.apptStart),
      apptEnd: onDay(stop.apptEnd),
    })),
  };
}

function draftFor(source: Source): RateConDraft {
  // latin1 so a PDF's binary stretches cannot throw off the search.
  const marker = source.bytes.toString('latin1').match(/TM-STANDIN:(clean|question|mismatch)/);
  const asked = marker === null ? undefined : ASKED_FOR[marker[1]!];
  if (asked !== undefined) return dated(asked);

  const digest = createHash('sha256').update(source.bytes).digest();
  return dated(DRAFTS[digest[0]! % DRAFTS.length]!);
}

/**
 * A verdict on a photograph, for a laptop with no key.
 *
 * Good, unless the photograph says otherwise. A real camera roll is mostly
 * usable photographs, and a stand-in that cried "retake" at random would make
 * the screens impossible to work on. A test asks for the other answers by
 * putting a marker in the file, exactly as the rate con fixtures do: a JPEG
 * comment survives being embedded in a PDF untouched, because the bytes go in
 * as they are.
 */
function verdictFor(source: Source): PhotoVerdict {
  const marker = source.bytes
    .toString('latin1')
    .match(/TM-STANDIN:(unreadable|unsigned|wrongkind)/);

  if (marker?.[1] === 'unreadable') {
    return {
      kind: 'pod',
      readable: false,
      signed: null,
      problems: ['It is too blurred to make out.'],
    };
  }
  if (marker?.[1] === 'unsigned') {
    return { kind: 'pod', readable: true, signed: false, problems: [] };
  }
  if (marker?.[1] === 'wrongkind') {
    return { kind: 'bol', readable: true, signed: null, problems: [] };
  }

  return { kind: 'pod', readable: true, signed: true, problems: [] };
}

export function standInReader(): Reader {
  return {
    name: 'stand-in',
    read: (source, model): Promise<Reading> => {
      const draft = draftFor(source);

      return Promise.resolve({
        ok: true,
        draft,
        // The raw column is meant to be what the reader returned, and what this
        // reader returned is an invention. Saying so there too means a draft
        // can be traced back to this file from the database alone.
        raw: { standIn: true, model, draft },
        model,
        // Nothing was spent. The quota is still taken, because the point of a
        // stand-in is that the path behaves the same.
        costMicros: 0,
      });
    },

    look: (source, model, expected): Promise<Look> => {
      const verdict = verdictFor(source);

      // Whatever the driver said it was, unless the file asked for a
      // disagreement: a stand-in arguing with the driver by accident would
      // put cards on Today that mean nothing.
      const kind = verdict.kind === 'bol' ? 'bol' : expected;

      return Promise.resolve({
        ok: true,
        verdict: { ...verdict, kind, signed: expected === 'pod' ? verdict.signed : null },
        raw: { standIn: true, model, verdict },
        model,
        costMicros: 0,
      });
    },

    readReceipt: (source, model): Promise<ReceiptReading> => {
      const draft = receiptFor(source);

      return Promise.resolve({
        ok: true,
        draft,
        raw: { standIn: true, model, draft },
        model,
        costMicros: 0,
      });
    },
  };
}

/**
 * A receipt, invented the same way everything else here is: a marker in the
 * file chooses the path, otherwise the file's own hash decides, so the same
 * photograph always gives the same figures.
 */
function receiptFor(source: Source): ReceiptDraft {
  const text = source.bytes.toString('latin1');

  if (/TM-STANDIN:toll/.test(text)) {
    return {
      boughtOn: '2026-11-28',
      vendor: 'Oklahoma Turnpike',
      amountCents: 1_480,
      gallons: null,
      state: null,
      category: 'tolls',
      problems: [],
    };
  }

  if (/TM-STANDIN:unreadable/.test(text)) {
    return {
      boughtOn: null,
      vendor: null,
      amountCents: null,
      gallons: null,
      state: null,
      category: null,
      problems: ['Nothing on it could be made out.'],
    };
  }

  // A tank of diesel, with the figures varying by the file so two receipts
  // are not the same receipt.
  const hash = createHash('sha256').update(source.bytes).digest();
  const gallons = 90 + (hash[0] ?? 0) / 4;
  const perGallon = 3.4 + (hash[1] ?? 0) / 1_000;

  return {
    boughtOn: '2026-11-28',
    vendor: "Love's Travel Stop",
    amountCents: Math.round(gallons * perGallon * 100),
    gallons: Math.round(gallons * 1_000) / 1_000,
    state: ['TN', 'GA', 'TX', 'AL'][(hash[2] ?? 0) % 4] ?? 'TN',
    category: 'fuel',
    problems: [],
  };
}
