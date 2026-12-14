/**
 * Where a load is in the whole job, not just the trip: booked through to the
 * driver being paid for it.
 *
 * Nothing here is stored on the load (CLAUDE.md rule 3: billing and pay
 * status are read from invoices and settlement lines). The server gathers the
 * facts, already turned into days on the carrier's own calendar, and this
 * decides what each step says. Pure: no database, network or clock — today is
 * passed in.
 */
import type { LoadStatus } from './load';

export type InvoiceStage = 'draft' | 'sent' | 'partly_paid' | 'paid';
export type SettlementStage = 'draft' | 'approved' | 'paid';

/** Every date is a "YYYY-MM-DD" day in the carrier's time zone, or null. */
export type JourneyFacts = {
  status: LoadStatus;
  bookedOn: string | null;
  dispatchedOn: string | null;
  /** The first pickup was left. */
  pickedUpOn: string | null;
  deliveredOn: string | null;
  /** The invoice carrying this load, if one exists and is not void. */
  invoice: {
    stage: InvoiceStage;
    issuedOn: string;
    sentOn: string | null;
    dueOn: string;
    /** The last payment towards it, once it is paid in full. */
    paidOn: string | null;
  } | null;
  /** The settlement paying the driver for this load, if not void. */
  settlement: {
    stage: SettlementStage;
    approvedOn: string | null;
    paidOn: string | null;
  } | null;
  today: string;
};

export const JOURNEY_STEPS = [
  'booked',
  'dispatched',
  'in_transit',
  'delivered',
  'invoiced',
  'paid',
  'settled',
] as const;
export type JourneyKey = (typeof JOURNEY_STEPS)[number];

const LABELS: Record<JourneyKey, string> = {
  booked: 'Booked',
  dispatched: 'Dispatched',
  in_transit: 'In transit',
  delivered: 'Delivered',
  invoiced: 'Invoiced',
  paid: 'Paid',
  settled: 'Driver paid',
};

/**
 * done: it happened, on `on`.
 * next: the one step waiting to happen.
 * late: the waiting step is overdue; `note` says why, in words.
 * todo: after the next one.
 */
export type StepState = 'done' | 'next' | 'late' | 'todo';

export type JourneyStep = {
  key: JourneyKey;
  label: string;
  state: StepState;
  on: string | null;
  note: string | null;
};

export type Journey = { cancelled: boolean; steps: JourneyStep[] };

/** Whole days from `from` to `to`, both "YYYY-MM-DD". */
export function daysBetween(from: string, to: string): number {
  const start = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const end = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((end - start) / 86_400_000);
}

const TRIP_ORDER: LoadStatus[] = ['draft', 'booked', 'dispatched', 'in_transit', 'delivered'];

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function loadJourney(facts: JourneyFacts): Journey {
  const reached = TRIP_ORDER.indexOf(facts.status);
  const { invoice, settlement, today } = facts;

  // Has each step happened, and when.
  const happened: Record<JourneyKey, { done: boolean; on: string | null }> = {
    booked: { done: reached >= 1, on: facts.bookedOn },
    dispatched: { done: reached >= 2, on: facts.dispatchedOn },
    in_transit: { done: reached >= 3, on: facts.pickedUpOn },
    delivered: { done: reached >= 4, on: facts.deliveredOn },
    invoiced: {
      done: invoice !== null && invoice.stage !== 'draft',
      on: invoice === null ? null : invoice.sentOn ?? invoice.issuedOn,
    },
    paid: { done: invoice?.stage === 'paid', on: invoice?.paidOn ?? null },
    settled: { done: settlement?.stage === 'paid', on: settlement?.paidOn ?? null },
  };

  // A cancelled load stops where it was; nothing after it is waiting.
  const cancelled = facts.status === 'cancelled';
  let nextFound = cancelled;

  const steps = JOURNEY_STEPS.map((key): JourneyStep => {
    const { done, on } = happened[key];
    if (done) return { key, label: LABELS[key], state: 'done', on, note: null };
    if (nextFound) return { key, label: LABELS[key], state: 'todo', on: null, note: null };

    nextFound = true;
    const waiting = whyWaiting(key, facts);
    return { key, label: LABELS[key], state: waiting.late ? 'late' : 'next', on: null, note: waiting.note };
  });

  // Paperwork can run ahead of the trip being marked (an invoice sent before
  // anyone pressed Delivered). Steps before a done one are not "waiting".
  const lastDone = steps.map((step) => step.state).lastIndexOf('done');
  for (let i = 0; i < lastDone; i += 1) {
    const step = steps[i]!;
    if (step.state !== 'done') steps[i] = { ...step, state: 'done', note: null };
  }

  return { cancelled, steps };

  function whyWaiting(key: JourneyKey, f: JourneyFacts): { late: boolean; note: string | null } {
    if (key === 'invoiced' && f.deliveredOn !== null) {
      const days = daysBetween(f.deliveredOn, today);
      const what = invoice?.stage === 'draft' ? 'Draft, not sent' : 'Not invoiced';
      return days >= 1 ? { late: true, note: `${what} · ${plural(days, 'day')}` } : { late: false, note: what };
    }
    if (key === 'paid' && invoice !== null) {
      const overdue = daysBetween(invoice.dueOn, today);
      if (overdue > 0) return { late: true, note: `Overdue ${plural(overdue, 'day')}` };
      return { late: false, note: invoice.stage === 'partly_paid' ? 'Part paid' : null };
    }
    if (key === 'settled' && settlement !== null) {
      return { late: false, note: settlement.stage === 'approved' ? 'Settlement approved' : 'On a draft settlement' };
    }
    return { late: false, note: null };
  }
}

/**
 * The one line a list row has room for: the step waiting, or the last done.
 * `warning` is true when the waiting step is late.
 */
export function journeyInShort(journey: Journey): { text: string; warning: boolean } {
  if (journey.cancelled) return { text: 'Cancelled', warning: false };
  const waiting = journey.steps.find((step) => step.state === 'next' || step.state === 'late');
  if (waiting === undefined) return { text: 'Driver paid', warning: false };
  if (waiting.state === 'late') return { text: waiting.note ?? waiting.label, warning: true };

  const done = journey.steps.filter((step) => step.state === 'done');
  const last = done[done.length - 1];
  if (last === undefined) return { text: 'Draft', warning: false };
  return { text: waiting.note === null ? last.label : `${last.label} · ${waiting.note}`, warning: false };
}
