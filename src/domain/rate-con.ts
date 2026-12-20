/**
 * What a rate confirmation says, and whether we believe it.
 *
 * Pure: no database, no network, no clock. The model produces a draft; this
 * decides whether the draft is usable and which fields a person should look at
 * before saving.
 *
 * docs/spec/architecture.md, AI document pipeline, step 4: "Validate in code.
 * Schema check plus business checks: dates in order, rate equals the sum of
 * charges, known state codes."
 *
 * The point of validating in code is that the model is a reader, not an
 * authority. Everything it returns is treated as a claim about a document,
 * and a claim that fails arithmetic is wrong no matter how confident it
 * sounded.
 */
import { CHARGE_KINDS, type ChargeKind } from './load';

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
  // The district and the territories a US carrier runs into.
  'DC', 'PR',
] as const;

export type UsState = (typeof US_STATES)[number];

export function isUsState(code: string): code is UsState {
  return (US_STATES as readonly string[]).includes(code.toUpperCase());
}

// ---------------------------------------------------------------------------
// What a reading claims
// ---------------------------------------------------------------------------
export type DraftStop = {
  type: 'pickup' | 'delivery';
  /** As printed on the document. */
  name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  /** Wall-clock, as printed: "2026-11-30T08:00". No zone — the dock's is used. */
  apptStart: string | null;
  apptEnd: string | null;
  reference: string | null;
};

export type DraftCharge = {
  kind: ChargeKind;
  description: string | null;
  amountCents: number;
};

export type RateConDraft = {
  brokerName: string | null;
  brokerMcNumber: string | null;
  brokerRef: string | null;
  /** What the document says the whole load pays, in cents. */
  totalRateCents: number | null;
  charges: DraftCharge[];
  stops: DraftStop[];
  totalMiles: number | null;
  /** Fields the reader was not sure about, by name: "brokerRef", "stops.1.apptStart". */
  uncertain: string[];
};

export type Problem = { field: string; what: string };

export type Checked = {
  /** False when the draft cannot be turned into a load at all. */
  usable: boolean;
  problems: Problem[];
  /** What the reader flagged, plus whatever the checks could not agree with. */
  uncertain: string[];
};

const ABSENT = new Set([
  'no pickup on the document',
  'no delivery on the document',
  'no rate on the document',
]);

/**
 * Whether a failed reading is worth paying for a second, dearer reading.
 *
 * The retry exists for readings that got the document wrong: lines that do not
 * add up, a state that is not a state, a time that is not a time. A better
 * model can fix those. It cannot put a rate on a bill of lading. When the only
 * complaints are things the document does not have, and those include the rate
 * or every stop, the document is not a rate con, and reading it again on
 * claude-sonnet-5-5 costs twenty times as much to be told the same. In
 * December 2026 every refused document on the live site was that case, and
 * every one was read twice.
 *
 * A pickup missing on a document that has a delivery and a rate is still read
 * again: that looks like a stop read as the wrong kind, which is a mistake.
 */
export function worthReadingAgain(checked: Checked): boolean {
  if (checked.usable) return false;
  const whats = checked.problems.map((problem) => problem.what);
  if (!whats.every((what) => ABSENT.has(what))) return true;
  const noRate = whats.includes('no rate on the document');
  const noStops =
    whats.includes('no pickup on the document') && whats.includes('no delivery on the document');
  return !(noRate || noStops);
}

function isWallClock(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value);
}

/**
 * Check a reading against arithmetic and the calendar.
 *
 * A problem means the draft is wrong and somebody must fix it. Uncertainty
 * means the draft may be right but nobody should save it unlooked at — which
 * is the difference between the screen refusing and the screen highlighting.
 */
export function checkDraft(draft: RateConDraft): Checked {
  const problems: Problem[] = [];
  const uncertain = new Set(draft.uncertain);

  // A load needs somewhere to come from and somewhere to go.
  const pickups = draft.stops.filter((stop) => stop.type === 'pickup');
  const deliveries = draft.stops.filter((stop) => stop.type === 'delivery');

  if (pickups.length === 0) problems.push({ field: 'stops', what: 'no pickup on the document' });
  if (deliveries.length === 0) {
    problems.push({ field: 'stops', what: 'no delivery on the document' });
  }

  // Dates in order: every appointment after the one before it.
  const times = draft.stops
    .map((stop, index) => ({ index, at: stop.apptStart }))
    .filter((entry): entry is { index: number; at: string } => entry.at !== null);

  for (const entry of times) {
    if (!isWallClock(entry.at)) {
      problems.push({
        field: `stops.${entry.index}.apptStart`,
        what: 'that is not a date and time',
      });
    }
  }

  for (let i = 1; i < times.length; i += 1) {
    const previous = times[i - 1];
    const current = times[i];
    if (previous === undefined || current === undefined) continue;
    if (current.at < previous.at) {
      // Out of order is not always wrong — a multi-stop load can be printed in
      // any order — so it is flagged rather than refused.
      uncertain.add(`stops.${current.index}.apptStart`);
    }
  }

  // Charges must add up to the rate the document states.
  const summed = draft.charges.reduce((total, charge) => total + charge.amountCents, 0);
  if (draft.totalRateCents !== null && draft.charges.length > 0 && summed !== draft.totalRateCents) {
    problems.push({
      field: 'charges',
      what: `the lines add up to ${summed} cents, not the ${draft.totalRateCents} printed`,
    });
  }

  if (draft.totalRateCents === null && draft.charges.length === 0) {
    problems.push({ field: 'charges', what: 'no rate on the document' });
  }

  for (const [index, charge] of draft.charges.entries()) {
    if (!(CHARGE_KINDS as readonly string[]).includes(charge.kind)) {
      problems.push({ field: `charges.${index}.kind`, what: 'not a kind of charge we know' });
    }
    if (!Number.isInteger(charge.amountCents)) {
      problems.push({ field: `charges.${index}.amountCents`, what: 'not a whole number of cents' });
    }
  }

  // State codes, because a stop in "TEXAS" or "Tx." will not match a facility.
  for (const [index, stop] of draft.stops.entries()) {
    if (stop.state !== null && !isUsState(stop.state)) {
      problems.push({ field: `stops.${index}.state`, what: `"${stop.state}" is not a state code` });
    }
  }

  if (draft.totalMiles !== null && (draft.totalMiles < 0 || draft.totalMiles > 20_000)) {
    problems.push({ field: 'totalMiles', what: 'not a believable number of miles' });
  }

  // Nothing identifies the broker. The load can still be made, but somebody
  // has to say who it is for.
  if (draft.brokerName === null && draft.brokerMcNumber === null) {
    uncertain.add('brokerName');
  }
  if (draft.brokerRef === null) uncertain.add('brokerRef');

  return {
    usable: problems.length === 0,
    problems,
    uncertain: [...uncertain].sort(),
  };
}

/** The rate as the draft has it: what it says, or the sum of its lines. */
export function draftRateCents(draft: RateConDraft): number {
  if (draft.totalRateCents !== null) return draft.totalRateCents;
  return draft.charges.reduce((total, charge) => total + charge.amountCents, 0);
}

// ---------------------------------------------------------------------------
// Matching what the document names to what the carrier already has
// ---------------------------------------------------------------------------
/**
 * docs/spec/architecture.md, step 5: "Broker, facilities and load are matched
 * to existing records by MC number, address and reference number. Unmatched
 * ones become 'create new?' choices."
 *
 * Matching is deliberately shy. A wrong match is worse than no match: it files
 * a load under the wrong broker, which comes out at invoicing when somebody
 * has already been paid or not paid. So a match has to be a match on something
 * that identifies a business — its MC number, or its name once the legal
 * suffix is off — and never on a resemblance.
 */
const SUFFIXES = new Set([
  'llc', 'l.l.c', 'inc', 'inc.', 'incorporated', 'corp', 'corp.', 'corporation',
  'co', 'co.', 'company', 'ltd', 'ltd.', 'limited', 'lp', 'llp', 'plc',
]);

/** Lowercase, stripped of punctuation and of the suffix a business files under. */
export function normalizeName(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s.]/g, ' ')
    .split(/\s+/)
    .filter((word) => word !== '');

  while (words.length > 1 && SUFFIXES.has(words[words.length - 1]!)) words.pop();

  return words.join(' ').replace(/\./g, '');
}

/** Digits only: "MC 883102", "mc-883102" and "883102" are one broker. */
export function normalizeMc(raw: string | null): string | null {
  if (raw === null) return null;
  const digits = raw.replace(/\D/g, '');
  return digits === '' ? null : digits;
}

export type KnownCustomer = { id: string; name: string; mcNumber: string | null };

export function matchCustomer(
  draft: Pick<RateConDraft, 'brokerName' | 'brokerMcNumber'>,
  customers: readonly KnownCustomer[],
): string | null {
  const mc = normalizeMc(draft.brokerMcNumber);
  if (mc !== null) {
    const byMc = customers.find((customer) => normalizeMc(customer.mcNumber) === mc);
    if (byMc !== undefined) return byMc.id;
  }

  if (draft.brokerName !== null) {
    const name = normalizeName(draft.brokerName);
    if (name !== '') {
      const byName = customers.find((customer) => normalizeName(customer.name) === name);
      if (byName !== undefined) return byName.id;
    }
  }

  return null;
}

export type KnownFacility = { id: string; name: string; address: string };

/**
 * A facility by name, or by the street number and city of its address.
 *
 * The address is one line on a facility record and three fields on a rate con,
 * so they are compared on the two parts that are hard to get wrong: the number
 * on the door and the town it is in. "4700 Sunbelt Drive, Dallas TX 75236"
 * matches a stop at 4700 Sunbelt Dr in Dallas; it does not match 4700 Sunbelt
 * Drive in Fort Worth, which is a different dock.
 */
export function matchFacility(
  stop: Pick<DraftStop, 'name' | 'address' | 'city'>,
  facilities: readonly KnownFacility[],
): string | null {
  if (stop.name !== null) {
    const name = normalizeName(stop.name);
    if (name !== '') {
      const byName = facilities.find((facility) => normalizeName(facility.name) === name);
      if (byName !== undefined) return byName.id;
    }
  }

  const number = stop.address?.trim().match(/^\d+/)?.[0] ?? null;
  const city = stop.city === null ? null : normalizeName(stop.city);

  if (number !== null && city !== null && city !== '') {
    const byAddress = facilities.find((facility) => {
      const address = normalizeName(facility.address);
      return address.startsWith(`${number} `) && address.includes(city);
    });
    if (byAddress !== undefined) return byAddress.id;
  }

  return null;
}

/**
 * Why a reading cannot become a load, in one plain sentence: "No pickup and
 * no rate on it." It used to read "The reading does not hold up: no pickup on
 * the document; no rate on the document", which sounds like the AI failed
 * when it read the document perfectly well and the document is simply not a
 * complete rate con (a BOL, say).
 */
const SHORT: Record<string, string> = {
  'no pickup on the document': 'no pickup',
  'no delivery on the document': 'no delivery',
  'no rate on the document': 'no rate',
};

export function refusalSentence(whats: readonly string[]): string {
  if (whats.length === 0) return 'It is not complete enough to book.';
  const allShort = whats.every((what) => SHORT[what] !== undefined);
  const parts = whats.map((what) => SHORT[what] ?? what);
  const list =
    parts.length === 1
      ? parts[0]!
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const sentence = `${list}${allShort ? ' on it' : ''}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** The same sentence, from one stored the old way on a document already read. */
export function plainRefusal(stored: string | null): string | null {
  if (stored === null) return null;
  const prefix = /^(The|That) reading does not hold up: /;
  if (!prefix.test(stored)) return stored;
  return refusalSentence(stored.replace(prefix, '').replace(/\.$/, '').split('; '));
}

// ---------------------------------------------------------------------------
// A date with no time
// ---------------------------------------------------------------------------
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An appointment printed as a date with no time, as the whole of that day.
 *
 * The reader used to be told to drop a date that had no time beside it, and
 * rate cons print delivery dates that way ("Deliver: 12/22"), so a load with
 * thirteen deliveries came in with no delivery date at all and sat on the
 * Dispatch board as if it ran forever (owner, 20 December 2026). Now the
 * reader returns the date alone and it is kept as 00:00–23:59 at that dock:
 * a day to be there, which is what the paper says. A "deliver by" date with no
 * start is the same day.
 */
export function wholeDayWindow(
  start: string | null,
  end: string | null,
): { apptStart: string | null; apptEnd: string | null } {
  const startDay = start !== null && DATE_ONLY.test(start);
  const endDay = end !== null && DATE_ONLY.test(end);

  if (start === null && end !== null) {
    return endDay ? { apptStart: `${end}T00:00`, apptEnd: `${end}T23:59` } : { apptStart: end, apptEnd: null };
  }
  if (start === null) return { apptStart: null, apptEnd: null };

  return {
    apptStart: startDay ? `${start}T00:00` : start,
    apptEnd: endDay ? `${end}T23:59` : end === null && startDay ? `${start}T23:59` : end,
  };
}

/** True when a window is the whole of one day: a date with no time on the paper. */
export function isWholeDay(start: string | null, end: string | null): boolean {
  if (start === null || end === null) return false;
  return start.slice(11, 16) === '00:00' && end.slice(11, 16) === '23:59' && start.slice(0, 10) === end.slice(0, 10);
}
