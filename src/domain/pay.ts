/**
 * What a driver is owed for a week.
 *
 * Pure: no database, no network, no clock. Money is integer cents throughout
 * (CLAUDE.md rule 2) — v1 did this in floating-point dollars, and a cent out
 * on a settlement is a driver standing in the office with a calculator.
 *
 * The rules are carried over from v1's app/actions/settlement-pay-rules.ts as
 * the build plan asks: the rules and their fixes, not the code structure.
 * Two things are deliberately different:
 *
 *   * v1's "hybrid" basis (per mile AND a percentage) is gone. Nobody at this
 *     fleet size runs one, and a driver who cannot say in one sentence how
 *     they are paid will not trust the statement.
 *   * A percentage never includes a charge the driver is reimbursed for. v1
 *     took its percentage of the whole load value, lumper included, and then
 *     paid the lumper back as well — the driver was paid for it twice, which
 *     nobody notices until an auditor does.
 */
export const PAY_BASES = ['per_mile', 'percent', 'flat', 'hourly'] as const;
export type PayBasis = (typeof PAY_BASES)[number];

const BASIS_LABELS: Record<PayBasis, string> = {
  per_mile: 'Per mile',
  percent: 'Percentage',
  flat: 'Flat per load',
  hourly: 'Hourly',
};

export function payBasisLabel(basis: PayBasis): string {
  return BASIS_LABELS[basis];
}

export type PayProfile = {
  id: string;
  basis: PayBasis;
  /** Cents a mile, a load, or an hour, by basis. Zero for a percentage. */
  rateCents: number;
  /** Basis points for a percentage driver: 2800 is 28%. */
  percentBp: number;
  /** What this driver is promised whatever the week does. */
  minimumCents: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
};

/** What a percentage driver takes a percentage of. */
export type PercentBase = 'all_billed' | 'linehaul_only';

export type PaidLoad = {
  loadId: string;
  loadNumber: string;
  /** The day it was delivered, in the carrier's own zone. */
  deliveredOn: string;
  /** Loaded miles and the deadhead to get there, as typed in or routed. */
  loadedMiles: number;
  emptyMiles: number;
  /** The linehaul billed to the customer. */
  linehaulCents: number;
  /** Everything else billed: fuel surcharge, detention, layover. */
  otherBilledCents: number;
  /** Charges on this load the driver is paid back for, such as a lumper. */
  reimbursedCents: number;
  /** Whether the packet has a proof of delivery. */
  hasPod: boolean;
};

export type Deduction = {
  id: string;
  kind: string;
  description: string;
  /** Always positive here; it becomes a negative line. */
  amountCents: number;
  frequency: 'weekly' | 'monthly';
  startsOn: string;
  endsOn: string | null;
};

export type Advance = {
  id: string;
  paidOn: string;
  amountCents: number;
  note: string | null;
};

export type LineKind = 'earning' | 'deduction' | 'reimbursement' | 'advance' | 'adjustment';

export type SettlementLine = {
  kind: LineKind;
  loadId: string | null;
  description: string;
  /** Signed: earnings positive, deductions negative. */
  amountCents: number;
  /** What produced it, for the audit entry and the screen. */
  source: 'auto' | 'manual';
  /**
   * The deduction or advance this line came from, so the caller can mark
   * that advance as taken without matching on the words of a description.
   */
  sourceId?: string | null;
};

export type ExceptionKind =
  | 'no_pod'
  | 'no_miles'
  | 'no_profile'
  | 'profile_changed'
  | 'negative';

export type SettlementException = {
  kind: ExceptionKind;
  /** The load it is about, where it is about one. */
  loadId: string | null;
  /** What to tell the office, in words they can act on. */
  words: string;
};

export type DraftSettlement = {
  lines: SettlementLine[];
  /** Everything owed: earnings, reimbursements and positive adjustments. */
  grossCents: number;
  /** Everything taken off, as a positive figure. */
  deductionsCents: number;
  /** Brought forward from a week that ended short. Never positive. */
  carriedInCents: number;
  /** What the driver is actually paid. Never negative. */
  netCents: number;
  /** What is still short after paying nothing. Never positive. */
  carriedOutCents: number;
  exceptions: SettlementException[];
  /** Loads held out of this settlement, and why. */
  heldLoadIds: string[];
};

// ---------------------------------------------------------------------------
// Which profile pays a load
// ---------------------------------------------------------------------------
/**
 * The profile in force on a day.
 *
 * A load is paid by the profile effective on the day it was DELIVERED, not
 * the day the settlement is built. A carrier who gives a driver a raise on
 * Thursday has not promised to repay Monday's load at the new rate, and
 * reading today's profile would do exactly that.
 */
export function profileOn(
  profiles: readonly PayProfile[],
  date: string,
): PayProfile | null {
  const covering = profiles.filter(
    (profile) =>
      profile.effectiveFrom <= date
      && (profile.effectiveTo === null || profile.effectiveTo >= date),
  );

  if (covering.length === 0) return null;

  // Two profiles covering one day is refused at the database, but if one ever
  // got through, the later one is the one somebody meant.
  return covering.reduce((latest, profile) =>
    profile.effectiveFrom > latest.effectiveFrom ? profile : latest,
  );
}

// ---------------------------------------------------------------------------
// What one load earns
// ---------------------------------------------------------------------------
export type LoadEarning = {
  cents: number;
  description: string;
  /** Set when the figure cannot be trusted, such as a load with no miles. */
  problem: ExceptionKind | null;
};

export function earningForLoad(
  load: PaidLoad,
  profile: PayProfile,
  base: PercentBase,
): LoadEarning {
  const where = `Load #${load.loadNumber}`;

  if (profile.basis === 'per_mile') {
    // Loaded and empty together: a driver is paid for the miles they drive,
    // and the deadhead to a pickup is the carrier's choice, not theirs.
    const miles = load.loadedMiles + load.emptyMiles;

    if (miles === 0) {
      return {
        cents: 0,
        description: `${where} — no miles entered`,
        problem: 'no_miles',
      };
    }

    const dollarsPerMile = (profile.rateCents / 100).toFixed(2);
    return {
      cents: Math.round(miles * profile.rateCents),
      description: `${where} — ${miles} miles at $${dollarsPerMile}`,
      problem: null,
    };
  }

  if (profile.basis === 'percent') {
    // Never the reimbursed charges: a lumper the driver paid comes back to
    // them in full on its own line, and taking a percentage of it as well
    // pays them for it twice (v1 did).
    const billed =
      base === 'linehaul_only'
        ? load.linehaulCents
        : load.linehaulCents + load.otherBilledCents;

    const percent = (profile.percentBp / 100).toFixed(2).replace(/\.?0+$/, '');
    return {
      cents: Math.round((billed * profile.percentBp) / 10_000),
      description:
        `${where} — ${percent}% of `
        + (base === 'linehaul_only' ? 'the linehaul' : 'what was billed'),
      problem: null,
    };
  }

  if (profile.basis === 'flat') {
    return { cents: profile.rateCents, description: `${where} — flat rate`, problem: null };
  }

  // Hourly drivers are not paid by the load at all: their hours are entered
  // on the settlement, because TruckMates has no timeclock and is not going
  // to guess at one from stop times.
  return { cents: 0, description: `${where}`, problem: null };
}

/** An hourly driver's week. Hours are entered by the office, to two decimals. */
export function hourlyEarning(hours: number, rateCents: number): LoadEarning {
  const cents = Math.round(hours * rateCents);
  const dollars = (rateCents / 100).toFixed(2);

  return {
    cents,
    description: `${hours} hours at $${dollars}`,
    problem: null,
  };
}

// ---------------------------------------------------------------------------
// Which deductions come off this week
// ---------------------------------------------------------------------------
/**
 * A weekly deduction comes off every settlement. A monthly one comes off the
 * week that contains the first of the month — one rule, no memory of other
 * settlements, and a carrier can say it in a sentence.
 */
export function deductionApplies(
  deduction: Deduction,
  periodStart: string,
  periodEnd: string,
): boolean {
  if (deduction.startsOn > periodEnd) return false;
  if (deduction.endsOn !== null && deduction.endsOn < periodStart) return false;

  if (deduction.frequency === 'weekly') return true;

  // The first of any month inside the period.
  const start = new Date(`${periodStart}T00:00:00Z`);
  const end = new Date(`${periodEnd}T00:00:00Z`);

  for (let day = start; day <= end; day = new Date(day.getTime() + 86_400_000)) {
    if (day.getUTCDate() === 1) return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// The week
// ---------------------------------------------------------------------------
export type DraftInput = {
  periodStart: string;
  periodEnd: string;
  loads: readonly PaidLoad[];
  profiles: readonly PayProfile[];
  deductions: readonly Deduction[];
  advances: readonly Advance[];
  /** What last week ended short by. Never positive. */
  carriedInCents: number;
  percentBase: PercentBase;
  /** Hours entered for an hourly driver; ignored for every other basis. */
  hoursWorked?: number;
  /** Loads the office has said to pay despite a missing POD. */
  includeAnyway?: readonly string[];
};

/**
 * A week's pay, built from delivered loads and everything that comes off it.
 *
 * Loads with no proof of delivery are held out rather than paid: a carrier
 * who pays for a load they cannot invoice has lent the driver money, and the
 * exception says so plainly so somebody can chase the POD or include it by
 * hand (docs/spec/flows.md, flow 4).
 */
export function buildDraft(input: DraftInput): DraftSettlement {
  const lines: SettlementLine[] = [];
  const exceptions: SettlementException[] = [];
  const heldLoadIds: string[] = [];
  const include = new Set(input.includeAnyway ?? []);

  const usedProfiles = new Set<string>();

  // Oldest first: a statement reads down the week in the order it happened.
  const loads = [...input.loads].sort((a, b) =>
    a.deliveredOn === b.deliveredOn
      ? a.loadNumber.localeCompare(b.loadNumber)
      : a.deliveredOn.localeCompare(b.deliveredOn),
  );

  const hourly = profileOn(input.profiles, input.periodEnd)?.basis === 'hourly';

  for (const load of loads) {
    if (!load.hasPod && !include.has(load.loadId)) {
      heldLoadIds.push(load.loadId);
      exceptions.push({
        kind: 'no_pod',
        loadId: load.loadId,
        words:
          `Load #${load.loadNumber} has no proof of delivery, so it is held out `
          + 'of this settlement. Add the POD, or include it anyway.',
      });
      continue;
    }

    const profile = profileOn(input.profiles, load.deliveredOn);

    if (profile === null) {
      heldLoadIds.push(load.loadId);
      exceptions.push({
        kind: 'no_profile',
        loadId: load.loadId,
        words:
          `Load #${load.loadNumber} was delivered on ${load.deliveredOn}, and this `
          + 'driver had no pay profile then. Set one up and build this week again.',
      });
      continue;
    }

    usedProfiles.add(profile.id);

    // A reimbursement is owed whether or not the load earns anything: the
    // driver has already handed over the cash.
    if (load.reimbursedCents > 0) {
      lines.push({
        kind: 'reimbursement',
        loadId: load.loadId,
        description: `Load #${load.loadNumber} — paid out of pocket`,
        amountCents: load.reimbursedCents,
        source: 'auto',
      });
    }

    if (profile.basis === 'hourly') continue;

    const earning = earningForLoad(load, profile, input.percentBase);

    if (earning.problem !== null) {
      exceptions.push({
        kind: earning.problem,
        loadId: load.loadId,
        words:
          `Load #${load.loadNumber} has no miles on it, so it pays nothing. `
          + 'Enter the miles and build this week again.',
      });
    }

    lines.push({
      kind: 'earning',
      loadId: load.loadId,
      description: earning.description,
      amountCents: earning.cents,
      source: 'auto',
    });
  }

  if (hourly && input.hoursWorked !== undefined && input.hoursWorked > 0) {
    const profile = profileOn(input.profiles, input.periodEnd);
    if (profile !== null) {
      usedProfiles.add(profile.id);
      const earning = hourlyEarning(input.hoursWorked, profile.rateCents);
      lines.push({
        kind: 'earning',
        loadId: null,
        description: earning.description,
        amountCents: earning.cents,
        source: 'auto',
      });
    }
  }

  // The guarantee, from v1: a driver promised a floor gets it topped up.
  const profileNow = profileOn(input.profiles, input.periodEnd);
  const earned = lines
    .filter((line) => line.kind === 'earning')
    .reduce((total, line) => total + line.amountCents, 0);

  if (profileNow?.minimumCents != null && earned < profileNow.minimumCents) {
    lines.push({
      kind: 'adjustment',
      loadId: null,
      description: `Minimum pay guarantee — topped up to $${(profileNow.minimumCents / 100).toFixed(2)}`,
      amountCents: profileNow.minimumCents - earned,
      source: 'auto',
    });
  }

  for (const deduction of input.deductions) {
    if (!deductionApplies(deduction, input.periodStart, input.periodEnd)) continue;

    lines.push({
      kind: 'deduction',
      loadId: null,
      description: deduction.description.trim() === '' ? deduction.kind : deduction.description,
      amountCents: -deduction.amountCents,
      source: 'auto',
      sourceId: deduction.id,
    });
  }

  for (const advance of input.advances) {
    if (advance.paidOn > input.periodEnd) continue;

    lines.push({
      kind: 'advance',
      loadId: null,
      description:
        advance.note === null || advance.note.trim() === ''
          ? `Advance paid ${advance.paidOn}`
          : `Advance paid ${advance.paidOn} — ${advance.note}`,
      amountCents: -advance.amountCents,
      source: 'auto',
      sourceId: advance.id,
    });
  }

  // A pay rise in the middle of a week is not wrong, but somebody should see
  // that this settlement was worked out two different ways.
  if (usedProfiles.size > 1) {
    exceptions.push({
      kind: 'profile_changed',
      loadId: null,
      words:
        'This driver’s pay changed during the period, so the loads before and '
        + 'after it were worked out at different rates.',
    });
  }

  const sums = totals(lines, input.carriedInCents);

  return {
    ...sums,
    lines,
    // A week that ends short is an exception of its own, and it is worked out
    // with the figures rather than above them.
    exceptions: [...exceptions, ...sums.exceptions],
    heldLoadIds,
  };
}

/**
 * The figures at the bottom of a statement.
 *
 * Exported because the same arithmetic has to hold after somebody adds a
 * bonus line by hand, and two versions of it would disagree one day.
 */
export function totals(
  lines: readonly SettlementLine[],
  carriedInCents: number,
): {
  grossCents: number;
  deductionsCents: number;
  carriedInCents: number;
  netCents: number;
  carriedOutCents: number;
  exceptions: SettlementException[];
} {
  const grossCents = lines
    .filter((line) => line.amountCents > 0)
    .reduce((total, line) => total + line.amountCents, 0);

  const deductionsCents = lines
    .filter((line) => line.amountCents < 0)
    .reduce((total, line) => total - line.amountCents, 0);

  const balance = grossCents - deductionsCents + carriedInCents;

  // A driver is never paid a negative amount. What is left over follows them
  // to next week and is said out loud on both settlements.
  const netCents = Math.max(0, balance);
  const carriedOutCents = Math.min(0, balance);

  const exceptions: SettlementException[] =
    balance < 0
      ? [
          {
            kind: 'negative',
            loadId: null,
            words:
              `This week comes to $${(balance / 100).toFixed(2)}. Nothing is paid and `
              + 'the balance carries to next week.',
          },
        ]
      : [];

  return { grossCents, deductionsCents, carriedInCents, netCents, carriedOutCents, exceptions };
}

// ---------------------------------------------------------------------------
// The period itself
// ---------------------------------------------------------------------------
/**
 * The week that has just closed, given today in the carrier's own zone.
 *
 * `weekEndsOn` is 0 for Sunday, so the default period is Monday to Sunday and
 * the job that builds settlements runs in the small hours of Monday — which
 * is what puts the card on Today when the office opens (flows.md, flow 4).
 */
export function lastClosedWeek(
  today: string,
  weekEndsOn: number,
): { periodStart: string; periodEnd: string } {
  const now = new Date(`${today}T00:00:00Z`);
  const day = now.getUTCDay();

  // How many days back the most recent end-of-week is, never today itself:
  // a week has not closed until the day after its last day.
  const back = ((day - weekEndsOn + 7) % 7) || 7;

  const end = new Date(now.getTime() - back * 86_400_000);
  const start = new Date(end.getTime() - 6 * 86_400_000);

  return {
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: end.toISOString().slice(0, 10),
  };
}

/**
 * The pay period a given day falls in.
 *
 * For an office asking for a particular week — one the worker was down for,
 * or the week before they started using TruckMates. They pick a day; this
 * works out which week that carrier calls it, so nobody has to know whether
 * their weeks start on a Monday.
 */
export function weekContaining(
  day: string,
  weekEndsOn: number,
): { periodStart: string; periodEnd: string } {
  const when = new Date(`${day}T00:00:00Z`);
  const forward = (weekEndsOn - when.getUTCDay() + 7) % 7;

  const end = new Date(when.getTime() + forward * 86_400_000);
  const start = new Date(end.getTime() - 6 * 86_400_000);

  return {
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: end.toISOString().slice(0, 10),
  };
}

/** The period in the words a statement uses. */
export function periodWords(periodStart: string, periodEnd: string): string {
  const spell = (date: string): string =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

  return `${spell(periodStart)} – ${spell(periodEnd)}`;
}
