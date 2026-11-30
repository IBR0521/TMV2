/**
 * What the money per mile comes to.
 *
 * Pure: no database, no network, no clock. The gathering is in
 * src/server/services/reports.ts; everything that divides one figure by
 * another lives here, where it can be checked a row at a time.
 *
 * Every report in TruckMates adds up the same three things — what came in,
 * what the driver was paid, what the fuel and the rest cost — so they are
 * defined once and the four screens group them differently.
 */
export type Money = {
  revenueCents: number;
  driverCents: number;
  fuelCents: number;
  otherCents: number;
};

export type Line = Money & {
  profitCents: number;
  miles: number;
  /** Null until there are miles to divide by. */
  revenuePerMileCents: number | null;
  costPerMileCents: number | null;
  profitPerMileCents: number | null;
};

export function line(money: Money, miles: number): Line {
  const costCents = money.driverCents + money.fuelCents + money.otherCents;
  const profitCents = money.revenueCents - costCents;

  const over = (value: number): number | null =>
    miles > 0 ? Math.round(value / miles) : null;

  return {
    ...money,
    profitCents,
    miles,
    revenuePerMileCents: over(money.revenueCents),
    costPerMileCents: over(costCents),
    profitPerMileCents: over(profitCents),
  };
}

/** Adding two rows up, for a group. */
export function plus(a: Money, b: Money): Money {
  return {
    revenueCents: a.revenueCents + b.revenueCents,
    driverCents: a.driverCents + b.driverCents,
    fuelCents: a.fuelCents + b.fuelCents,
    otherCents: a.otherCents + b.otherCents,
  };
}

export const NOTHING: Money = {
  revenueCents: 0,
  driverCents: 0,
  fuelCents: 0,
  otherCents: 0,
};

/**
 * What a group of loads comes to.
 *
 * Grouped rather than averaged: the profit a mile over ten loads is the
 * profit of all ten over the miles of all ten, not the average of ten
 * figures. The two differ whenever the loads are different lengths, which is
 * always, and the second one flatters short expensive runs.
 */
export function group<K extends string>(
  rows: readonly { key: K; money: Money; miles: number }[],
): Map<K, Line> {
  const held = new Map<K, { money: Money; miles: number }>();

  for (const row of rows) {
    const already = held.get(row.key) ?? { money: NOTHING, miles: 0 };
    held.set(row.key, {
      money: plus(already.money, row.money),
      miles: already.miles + row.miles,
    });
  }

  return new Map([...held].map(([key, value]) => [key, line(value.money, value.miles)]));
}

/** One field of a CSV, quoted so a comma in a name cannot shift a column. */
export function csvField(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/** Dollars, as a spreadsheet wants them: a plain number, two decimals. */
export function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function csv(
  header: readonly string[],
  rows: readonly (readonly (string | number)[])[],
): string {
  const lines = [
    header.map(csvField).join(','),
    ...rows.map((row) => row.map(csvField).join(',')),
  ];

  return `${lines.join('\n')}\n`;
}
