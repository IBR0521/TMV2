/**
 * The free period: six months for the first ten carriers, 14 days for
 * everybody after them (docs/spec/spec.md, Decisions). The current time is
 * always an argument: the same inputs give the same answer in a test and on
 * screen.
 *
 * Pure: no database, no network, no clock.
 */
export const TRIAL_DAYS = 14;

/**
 * The founding carriers (owner, 15 December 2026): the first ten to sign up
 * get six months free while they help shape TruckMates. The database hands the
 * places out (tm_create_company_with_owner, which has the same two numbers);
 * these are for the words.
 */
export const FOUNDING_PLACES = 10;
export const FOUNDING_MONTHS = 6;

/**
 * Whether the public site still offers founding places. The database stops
 * giving them by itself after the tenth; this is the site's half, and is set
 * to false by hand when that happens, so the eleventh carrier reads "14 days"
 * before signing up rather than after. The public site cannot ask the
 * database: nothing there is callable before sign-in.
 */
export const FOUNDING_OPEN = true;

/**
 * Whether a carrier can pay yet. False until Paddle is switched on (phase 8b).
 * While it is false, a free period that ends is carried on by writing to
 * support, so no screen may tell anybody to "pick a plan": there is nothing
 * to pick.
 */
export const PAYING_IS_ON = false;

/** What the public site offers, short enough for a line under a button. */
export function freeOffer(): string {
  return FOUNDING_OPEN
    ? `${FOUNDING_MONTHS} months free for the first ${FOUNDING_PLACES} carriers`
    : `${TRIAL_DAYS} days free`;
}

/** The same in two or three words, for a figure on its own. */
export function freeOfferShort(): string {
  return FOUNDING_OPEN ? `${FOUNDING_MONTHS} months free` : `${TRIAL_DAYS} days free`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left, never negative. 0 means the trial ends today or has ended. */
export function trialDaysLeft(trialEndsAt: Date | string | null, now: Date): number {
  if (trialEndsAt === null) return 0;
  const ends = typeof trialEndsAt === 'string' ? new Date(trialEndsAt) : trialEndsAt;
  if (Number.isNaN(ends.getTime())) return 0;
  const ms = ends.getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY_MS);
}

export function trialHasEnded(trialEndsAt: Date | string | null, now: Date): boolean {
  return trialDaysLeft(trialEndsAt, now) === 0;
}

/** Wording for the sidebar, in the house style: facts, no sentences. */
export function trialLabel(trialEndsAt: Date | string | null, now: Date, founding = false): string {
  const days = trialDaysLeft(trialEndsAt, now);
  const name = founding ? 'Founding carrier' : 'Trial';
  if (days === 0) return founding ? 'Free period ended' : 'Trial ended';
  if (days === 1) return `${name} · 1 day left`;
  return `${name} · ${days} days left`;
}

// ---------------------------------------------------------------------------
// What an account may still do
// ---------------------------------------------------------------------------
/**
 * How long a failed payment is carried before the account goes read-only.
 *
 * A card that expires on a Tuesday should not take the dispatch board away
 * on the Tuesday: the office would be running a week of loads out of a
 * notebook while somebody finds the new card. A week is long enough to sort
 * it out and short enough not to be free.
 *
 * The trial has no grace of its own — it is already the grace.
 */
export const GRACE_DAYS = 7;

/** Shown from here on: a week out, the end of a trial is worth a banner. */
export const TRIAL_WARNING_DAYS = 7;

export type PlanState = {
  status: 'trialing' | 'active' | 'past_due' | 'cancelled';
  /** One of the first ten carriers, free for six months. */
  founding?: boolean;
  trialEndsAt: string | null;
  /** When the paid period ended, which is when a failed payment was due. */
  currentPeriodEnd: string | null;
};

export type AccessState = 'trialing' | 'active' | 'grace' | 'locked';

export type Banner = {
  tone: 'info' | 'warning';
  label: string;
  words: string;
};

export type Access = {
  state: AccessState;
  /** False once the account is read-only. Reading and exporting never stop. */
  canWrite: boolean;
  /** Days left of the trial or the grace period; 0 otherwise. */
  daysLeft: number;
  /** What to say across the top of every screen, or null for nothing. */
  banner: Banner | null;
};

function days(ends: string | null, now: Date): number {
  return trialDaysLeft(ends, now);
}

/**
 * What an account may still do, and what to tell it.
 *
 * Read-only rather than locked out: the carrier's invoices, settlements and
 * documents are their own business records, and a company that cannot read
 * its own books because a card expired is a company that will never pay the
 * bill. docs/spec/spec.md, Decisions — Trial.
 */
export function accessOf(plan: PlanState, now: Date): Access {
  if (plan.status === 'active') {
    return { state: 'active', canWrite: true, daysLeft: 0, banner: null };
  }

  if (plan.status === 'trialing') {
    const left = days(plan.trialEndsAt, now);

    const founding = plan.founding === true;

    if (left === 0) {
      return {
        state: 'locked',
        canWrite: false,
        daysLeft: 0,
        banner: {
          tone: 'warning',
          label: founding ? 'Free period ended' : 'Trial ended',
          words:
            `${founding ? 'Your six free months have' : 'Your trial has'} ended, so TruckMates `
            + 'is read-only. Everything is still here and still exportable. '
            + (PAYING_IS_ON
              ? 'Pick a plan in Settings to carry on working.'
              : 'To carry on working, write to us; the address is in Settings, under Plan and billing.'),
        },
      };
    }

    return {
      state: 'trialing',
      canWrite: true,
      daysLeft: left,
      banner:
        left > TRIAL_WARNING_DAYS
          ? null
          : {
              tone: left <= 3 ? 'warning' : 'info',
              label: trialLabel(plan.trialEndsAt, now, founding),
              words:
                `${left === 1 ? 'Tomorrow' : `In ${left} days`} this account goes read-only`
                + (PAYING_IS_ON
                  ? ' until you pick a plan. Nothing is deleted and nothing is charged by surprise.'
                  : '. Nothing is deleted and nothing is charged. To keep it going, write to us; '
                    + 'the address is in Settings, under Plan and billing.'),
            },
    };
  }

  if (plan.status === 'past_due') {
    const left = graceLeft(plan.currentPeriodEnd, now);

    if (left <= 0) {
      return {
        state: 'locked',
        canWrite: false,
        daysLeft: 0,
        banner: {
          tone: 'warning',
          label: 'Payment failed',
          words:
            'We could not take the payment, so TruckMates is read-only. Everything is still '
            + 'here and still exportable. Update the card in Settings to carry on working.',
        },
      };
    }

    return {
      state: 'grace',
      canWrite: true,
      daysLeft: left,
      banner: {
        tone: 'warning',
        label: 'Payment failed',
        words:
          `We could not take the payment. Update the card in Settings within ${left} `
          + `${left === 1 ? 'day' : 'days'} and nothing changes; after that the account goes `
          + 'read-only.',
      },
    };
  }

  // Cancelled, by them or by us.
  return {
    state: 'locked',
    canWrite: false,
    daysLeft: 0,
    banner: {
      tone: 'warning',
      label: 'Subscription ended',
      words:
        'This subscription has ended, so TruckMates is read-only. Everything is still here '
        + 'and still exportable. Start a plan in Settings to carry on working.',
    },
  };
}

/**
 * Days of grace left after the paid period ended on `endedOn`.
 *
 * A period that has not ended yet has its whole grace still ahead of it, and
 * so does an account with no date on record: a missing date is our gap, not
 * the carrier's, and the wrong way to fail is to take their dispatch board
 * away over it.
 */
export function graceLeft(endedOn: string | null, now: Date): number {
  if (endedOn === null) return GRACE_DAYS;

  const ended = new Date(endedOn);
  if (Number.isNaN(ended.getTime())) return GRACE_DAYS;

  const gone = Math.floor((now.getTime() - ended.getTime()) / DAY_MS);
  return Math.min(GRACE_DAYS, Math.max(0, GRACE_DAYS - gone));
}
