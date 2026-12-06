/**
 * What an invoice comes to.
 *
 * Pure: no database, no network, no clock. Money is integer cents throughout
 * (CLAUDE.md rule 2) — v1 did this arithmetic in floating-point dollars and
 * rounded at every step, which is the oldest bug in accounting software.
 *
 * The formulas here are carried over from v1's lib/finance-settings.ts and
 * app/actions/detention-invoice.ts, as the build plan asks: the formulas and
 * the fixes, not the code structure. Where a comment says a fix, it is one
 * somebody found the hard way on a real invoice.
 */
export type InvoiceLineKind =
  | 'linehaul'
  | 'fuel_surcharge'
  | 'detention'
  | 'lumper'
  | 'layover'
  | 'tonu'
  | 'other';

export type InvoiceLine = {
  kind: InvoiceLineKind;
  description: string;
  amountCents: number;
};

// ---------------------------------------------------------------------------
// Tax
// ---------------------------------------------------------------------------
/**
 * A tax a carrier charges. Most US freight has none at all, which is why
 * everything here returns the amount untouched when nothing applies.
 */
export type TaxRule = {
  name: string;
  /** Which of the two shapes this rule is. */
  kind: 'percentage' | 'fixed';
  /** For a percentage rule: 8.25 means 8.25%. */
  rate: number;
  /** For a fixed rule: the amount it adds, in cents. */
  amountCents: number;
  appliesTo: 'all' | 'states' | 'customers';
  states: string[];
  customerIds: string[];
};

/** What a carrier has set up when it has no rules of its own. */
export type TaxDefaults = {
  enabled: boolean;
  /** A percentage, as above. */
  rate: number;
  name: string;
  /**
   * True when the figures on the load already contain the tax. Every
   * reconciliation problem in v1 came from this flag.
   */
  inclusive: boolean;
};

export type TaxedLine = { name: string; kind: 'percentage' | 'fixed'; amountCents: number };

export type Taxes = {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  lines: TaxedLine[];
  inclusive: boolean;
};

export type Where = { customerId?: string | null; stateCode?: string | null };

/** Whether a rule covers this customer, in this state. */
export function taxApplies(rule: TaxRule, where: Where): boolean {
  if (rule.appliesTo === 'all') return true;

  if (rule.appliesTo === 'states') {
    if (where.stateCode == null) return false;
    return rule.states.map((state) => state.toUpperCase()).includes(where.stateCode.toUpperCase());
  }

  if (where.customerId == null) return false;
  return rule.customerIds.includes(where.customerId);
}

/**
 * Work out the tax on an amount.
 *
 * Two fixes from v1, both about the tax-inclusive case, both found on real
 * invoices that would not reconcile:
 *
 *   1. When the amount already contains tax, the pre-tax subtotal has to be
 *      backed out *before* any per-line tax is worked out. Computing each
 *      line on the gross gives numbers that do not add up to what the
 *      customer is being asked to pay.
 *   2. The tax figure reported is the difference between the total and the
 *      backed-out subtotal, not the sum of the lines. Rounding each line
 *      separately leaves the three numbers a cent apart often enough to
 *      matter, and an invoice whose own columns disagree is one a broker
 *      sends back.
 */
export function resolveTaxes(args: {
  amountCents: number;
  rules: readonly TaxRule[];
  defaults: TaxDefaults;
  where?: Where;
}): Taxes {
  const { amountCents, defaults } = args;
  const where = args.where ?? {};
  const inclusive = defaults.inclusive;

  const applicable = args.rules.filter((rule) => taxApplies(rule, where));

  if (applicable.length === 0) {
    if (!defaults.enabled || defaults.rate === 0) {
      return {
        subtotalCents: amountCents,
        taxCents: 0,
        totalCents: amountCents,
        lines: [],
        inclusive,
      };
    }

    if (inclusive) {
      const subtotalCents = Math.round(amountCents / (1 + defaults.rate / 100));
      const taxCents = amountCents - subtotalCents;

      return {
        subtotalCents,
        taxCents,
        totalCents: amountCents,
        lines: [{ name: defaults.name, kind: 'percentage', amountCents: taxCents }],
        inclusive: true,
      };
    }

    const taxCents = Math.round((amountCents * defaults.rate) / 100);

    return {
      subtotalCents: amountCents,
      taxCents,
      totalCents: amountCents + taxCents,
      lines: [{ name: defaults.name, kind: 'percentage', amountCents: taxCents }],
      inclusive: false,
    };
  }

  // Fix 1: back the subtotal out first when the amount already contains tax.
  const fixedCents = applicable
    .filter((rule) => rule.kind === 'fixed')
    .reduce((total, rule) => total + rule.amountCents, 0);
  const percentage = applicable
    .filter((rule) => rule.kind === 'percentage')
    .reduce((total, rule) => total + rule.rate, 0);

  const subtotalCents = inclusive
    ? Math.round((amountCents - fixedCents) / (1 + percentage / 100))
    : amountCents;

  const lines: TaxedLine[] = applicable.map((rule) =>
    rule.kind === 'fixed'
      ? { name: rule.name, kind: 'fixed', amountCents: rule.amountCents }
      : {
          name: rule.name,
          kind: 'percentage',
          amountCents: Math.round((subtotalCents * rule.rate) / 100),
        },
  );

  if (inclusive) {
    // Fix 2: the difference, not the sum of the lines, so the three numbers
    // on the invoice agree with each other.
    return {
      subtotalCents,
      taxCents: amountCents - subtotalCents,
      totalCents: amountCents,
      lines,
      inclusive: true,
    };
  }

  const taxCents = lines.reduce((total, line) => total + line.amountCents, 0);

  return {
    subtotalCents,
    taxCents,
    totalCents: subtotalCents + taxCents,
    lines,
    inclusive: false,
  };
}

// ---------------------------------------------------------------------------
// Detention
// ---------------------------------------------------------------------------
/** What a carrier charges for waiting, when nobody has said otherwise. */
export const DEFAULT_DETENTION_CENTS_PER_HOUR = 7_500;

/**
 * What the wait is worth.
 *
 * Straight hours by the hourly rate, from v1 — no minimum and no rounding up
 * to the next hour, because neither was ever agreed with a broker and
 * inventing one produces invoices that get short-paid.
 *
 * The minutes come from src/domain/detention.ts, which already decided how
 * much of the wait was over the dock's free time.
 */
export function detentionCents(args: { overMinutes: number; centsPerHour?: number }): number {
  const rate = args.centsPerHour ?? DEFAULT_DETENTION_CENTS_PER_HOUR;
  const minutes = Math.max(0, args.overMinutes);

  return Math.round((minutes / 60) * rate);
}

/** "Detention (2.5h @ $75/hr)", as v1 wrote it on the line. */
export function detentionDescription(args: { overMinutes: number; centsPerHour?: number }): string {
  const rate = args.centsPerHour ?? DEFAULT_DETENTION_CENTS_PER_HOUR;
  const hours = Math.max(0, args.overMinutes) / 60;

  return `Detention (${hours.toFixed(1)}h @ $${(rate / 100).toFixed(0)}/hr)`;
}

// ---------------------------------------------------------------------------
// Fuel surcharge
// ---------------------------------------------------------------------------
export type FuelSurcharge =
  | { method: 'none' }
  | { method: 'flat'; amountCents: number }
  | { method: 'per_mile'; centsPerMile: number }
  | { method: 'percentage'; percent: number };

/**
 * The fuel surcharge, from v1's calculateFuelSurcharge.
 *
 * A figure printed on the rate confirmation beats any of it: the broker has
 * told us what they are paying, and a carrier's own default is a guess about
 * a number somebody else has already decided.
 */
export function fuelSurchargeCents(
  settings: FuelSurcharge,
  load: { linehaulCents: number; miles: number; printedCents?: number | null },
): number {
  if (load.printedCents != null && load.printedCents > 0) return load.printedCents;

  if (settings.method === 'none') return 0;
  if (settings.method === 'flat') return settings.amountCents;
  if (settings.method === 'per_mile') return Math.round(settings.centsPerMile * load.miles);

  if (settings.percent === 0 || load.linehaulCents === 0) return 0;
  return Math.round((load.linehaulCents * settings.percent) / 100);
}

// ---------------------------------------------------------------------------
// What is owed
// ---------------------------------------------------------------------------
export function linesTotalCents(lines: readonly InvoiceLine[]): number {
  return lines.reduce((total, line) => total + line.amountCents, 0);
}

/** What is left on an invoice after the payments put against it. */
export function balanceCents(totalCents: number, allocatedCents: number): number {
  return totalCents - allocatedCents;
}

export type InvoiceStatus = 'draft' | 'sent' | 'partly_paid' | 'paid' | 'void';

/**
 * Where an invoice stands once money arrives.
 *
 * Read from the payments, never stored twice: a status column and an
 * allocations table that disagree is a carrier chasing money it already has.
 * Void and draft are decisions somebody made and are left alone.
 */
export function statusAfterPayment(args: {
  status: InvoiceStatus;
  totalCents: number;
  allocatedCents: number;
}): InvoiceStatus {
  if (args.status === 'void' || args.status === 'draft') return args.status;
  if (args.allocatedCents <= 0) return 'sent';
  if (args.allocatedCents >= args.totalCents) return 'paid';
  return 'partly_paid';
}

// ---------------------------------------------------------------------------
// Aging
// ---------------------------------------------------------------------------
export const AGING_BUCKETS = ['current', '1-30', '31-60', '61-90', '90+'] as const;

export type AgingBucket = (typeof AGING_BUCKETS)[number];

/**
 * How late an invoice is, in the columns every carrier's AR report uses.
 *
 * Worked out from the due date and today, never stored: "overdue" that was
 * written down last Tuesday is a number nobody can trust (CLAUDE.md rule 3).
 */
export function agingBucket(dueOn: string, today: string): AgingBucket {
  const days = Math.floor(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 86_400_000,
  );

  if (days <= 0) return 'current';
  if (days <= 30) return '1-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

export function isOverdue(dueOn: string, today: string, status: InvoiceStatus): boolean {
  if (status !== 'sent' && status !== 'partly_paid') return false;
  return agingBucket(dueOn, today) !== 'current';
}
