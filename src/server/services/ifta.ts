import {
  buildIftaQuarter,
  quarterLabel,
  quarterOf,
  quarterRange,
  type IftaQuarter,
  type Quarter,
} from '@/domain/ifta';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { ActionError } from '../errors';
import * as audit from './audit';

/**
 * The quarterly return: gathering the miles and the gallons, working it out
 * with src/domain/ifta.ts, and keeping what was worked out.
 *
 * Miles come from load_state_miles, which is typed in until the routing
 * server splits a route by state boundaries (phase 7b). Gallons come from
 * fuel_purchases — a card file or a photographed receipt. Rates come from the
 * global table, loaded from a published file each quarter.
 *
 * A draft is rebuilt whenever anybody asks. A filed return is not: it is what
 * was sent, and a rate that changes next year must not rewrite last year's.
 */
export type IftaReportRow = {
  id: string;
  year: number;
  quarter: number;
  label: string;
  status: 'draft' | 'reviewed' | 'filed' | 'void';
  totalMiles: number;
  totalGallons: number;
  fleetMpg: number;
  netTaxCents: number;
  builtAt: string;
  filedAt: string | null;
};

export type IftaDetail = {
  report: IftaReportRow;
  quarter: IftaQuarter;
  /** Loads delivered in the quarter with no state miles entered against them. */
  loadsWithoutMiles: { id: string; loadNumber: string; miles: number }[];
};

function rowOf(row: {
  id: string;
  year: number;
  quarter: number;
  status: 'draft' | 'reviewed' | 'filed' | 'void';
  total_miles: number | string;
  total_gallons: number | string;
  fleet_mpg: number | string;
  net_tax_cents: number;
  built_at: string;
  filed_at: string | null;
}): IftaReportRow {
  return {
    id: row.id,
    year: row.year,
    quarter: row.quarter,
    label: quarterLabel({ year: row.year, quarter: row.quarter }),
    status: row.status,
    totalMiles: Number(row.total_miles),
    totalGallons: Number(row.total_gallons),
    fleetMpg: Number(row.fleet_mpg),
    netTaxCents: row.net_tax_cents,
    builtAt: row.built_at,
    filedAt: row.filed_at,
  };
}

export async function listIftaReports(ctx: Ctx): Promise<IftaReportRow[]> {
  const { data, error } = await ctx.db
    .from('ifta_reports')
    .select('id, year, quarter, status, total_miles, total_gallons, fleet_mpg, net_tax_cents, built_at, filed_at')
    .eq('company_id', ctx.companyId)
    .order('year', { ascending: false })
    .order('quarter', { ascending: false })
    .limit(24);

  if (error) fail(error, 'The IFTA returns could not be read.');

  return data.map(rowOf);
}

/**
 * The most recent quarter that has anything in it: a return already built,
 * fuel bought, or miles split by state.
 *
 * A carrier opening the IFTA screen should land on the quarter worth looking
 * at rather than on an empty one they then have to navigate away from.
 */
export async function quarterWithSomethingIn(
  ctx: Ctx,
  today: string,
): Promise<Quarter | null> {
  const [report, fuel, miles] = await Promise.all([
    ctx.db
      .from('ifta_reports')
      .select('year, quarter')
      .eq('company_id', ctx.companyId)
      .order('year', { ascending: false })
      .order('quarter', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ctx.db
      .from('fuel_purchases')
      .select('bought_on')
      .eq('company_id', ctx.companyId)
      .order('bought_on', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ctx.db
      .from('load_state_miles')
      .select('created_at')
      .eq('company_id', ctx.companyId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const candidates: Quarter[] = [];

  if (report.data !== null) {
    candidates.push({ year: report.data.year, quarter: report.data.quarter });
  }
  if (fuel.data !== null) candidates.push(quarterOf(fuel.data.bought_on));
  if (miles.data !== null) candidates.push(quarterOf(today));

  if (candidates.length === 0) return null;

  return candidates.reduce((latest, candidate) =>
    candidate.year > latest.year ||
    (candidate.year === latest.year && candidate.quarter > latest.quarter)
      ? candidate
      : latest,
  );
}

/** Everything the quarter is worked out from, read fresh. */
async function gather(ctx: Ctx, quarter: Quarter): Promise<IftaQuarter> {
  const { from, to } = quarterRange(quarter);

  const [loads, fuel, rates] = await Promise.all([
    ctx.db
      .from('loads')
      .select('id, load_state_miles(state, miles)')
      .eq('company_id', ctx.companyId)
      .eq('status', 'delivered')
      .gte('delivered_at', `${from}T00:00:00Z`)
      .lte('delivered_at', `${to}T23:59:59Z`),
    ctx.db
      .from('fuel_purchases')
      .select('state, gallons, amount_cents')
      .eq('company_id', ctx.companyId)
      .gte('bought_on', from)
      .lte('bought_on', to),
    ctx.db
      .from('ifta_tax_rates')
      .select('state, rate')
      .eq('year', quarter.year)
      .eq('quarter', quarter.quarter),
  ]);

  if (loads.error) fail(loads.error, 'The loads could not be read.');
  if (fuel.error) fail(fuel.error, 'The fuel could not be read.');
  if (rates.error) fail(rates.error, 'The tax rates could not be read.');

  const miles = new Map<string, number>();
  for (const load of loads.data) {
    for (const split of load.load_state_miles ?? []) {
      miles.set(split.state, (miles.get(split.state) ?? 0) + split.miles);
    }
  }

  const gallons = new Map<string, { gallons: number; amountCents: number }>();
  for (const purchase of fuel.data) {
    const held = gallons.get(purchase.state) ?? { gallons: 0, amountCents: 0 };
    gallons.set(purchase.state, {
      gallons: held.gallons + Number(purchase.gallons),
      amountCents: held.amountCents + purchase.amount_cents,
    });
  }

  return buildIftaQuarter({
    milesByState: [...miles].map(([state, value]) => ({ state, miles: value })),
    fuelByState: [...gallons].map(([state, value]) => ({ state, ...value })),
    rates: rates.data.map((rate) => ({ state: rate.state, rate: Number(rate.rate) })),
  });
}

/**
 * Build the quarter, or work it out again.
 *
 * Idempotent: a quarter already there is updated rather than doubled, and a
 * filed one is left exactly as it was filed.
 */
export async function buildQuarter(ctx: Ctx, quarter: Quarter): Promise<string> {
  const { data: existing } = await ctx.db
    .from('ifta_reports')
    .select('id, status')
    .eq('company_id', ctx.companyId)
    .eq('year', quarter.year)
    .eq('quarter', quarter.quarter)
    .maybeSingle();

  if (existing?.status === 'filed') {
    throw new ActionError('That quarter has been filed. It is what was sent.');
  }

  const worked = await gather(ctx, quarter);

  const row = {
    company_id: ctx.companyId,
    year: quarter.year,
    quarter: quarter.quarter,
    lines: worked.lines as never,
    total_miles: worked.totalMiles,
    total_gallons: worked.totalGallons,
    fleet_mpg: worked.fleetMpg,
    net_tax_cents: worked.netTaxCents,
    built_at: new Date().toISOString(),
    status: 'draft' as const,
  };

  if (existing === null) {
    const { data, error } = await ctx.db
      .from('ifta_reports')
      .insert(row)
      .select('id')
      .single();

    if (error) fail(error, 'That quarter could not be built.');

    await audit.record(ctx, {
      action: 'ifta.built',
      subjectType: 'ifta_report',
      subjectId: data.id,
      after: { quarter: quarterLabel(quarter), netTaxCents: worked.netTaxCents },
    });

    return data.id;
  }

  const { error } = await ctx.db
    .from('ifta_reports')
    .update(row)
    .eq('company_id', ctx.companyId)
    .eq('id', existing.id);

  if (error) fail(error, 'That quarter could not be built again.');

  return existing.id;
}

export async function getIftaReport(ctx: Ctx, reportId: string): Promise<IftaDetail | null> {
  const { data, error } = await ctx.db
    .from('ifta_reports')
    .select('id, year, quarter, status, lines, total_miles, total_gallons, fleet_mpg, net_tax_cents, built_at, filed_at')
    .eq('company_id', ctx.companyId)
    .eq('id', reportId)
    .maybeSingle();

  if (error) fail(error, 'That return could not be read.');
  if (data === null) return null;

  const quarter = { year: data.year, quarter: data.quarter };
  const { from, to } = quarterRange(quarter);

  // A filed return shows what was filed. A draft is worked out again every
  // time it is opened, so entering miles or importing fuel shows up at once.
  const worked =
    data.status === 'filed'
      ? await Promise.resolve(storedQuarter(data))
      : await gather(ctx, quarter);

  const { data: loads } = await ctx.db
    .from('loads')
    .select('id, load_number, total_miles, empty_miles, load_state_miles(state)')
    .eq('company_id', ctx.companyId)
    .eq('status', 'delivered')
    .gte('delivered_at', `${from}T00:00:00Z`)
    .lte('delivered_at', `${to}T23:59:59Z`);

  const loadsWithoutMiles = (loads ?? [])
    .filter((load) => (load.load_state_miles ?? []).length === 0)
    .map((load) => ({
      id: load.id,
      loadNumber: load.load_number,
      miles: (load.total_miles ?? 0) + (load.empty_miles ?? 0),
    }));

  return { report: rowOf(data), quarter: worked, loadsWithoutMiles };
}

/** What was filed, read back off the row rather than worked out again. */
function storedQuarter(row: {
  lines: unknown;
  total_miles: number | string;
  total_gallons: number | string;
  fleet_mpg: number | string;
  net_tax_cents: number;
}): IftaQuarter {
  const lines = Array.isArray(row.lines) ? (row.lines as IftaQuarter['lines']) : [];

  const totalMiles = Number(row.total_miles);
  const totalGallons = Number(row.total_gallons);

  return {
    lines,
    totalMiles,
    totalGallons,
    fleetMpg: Number(row.fleet_mpg),
    mpgEstimated: totalGallons <= 0 || totalMiles <= 0,
    missing:
      totalGallons <= 0 && totalMiles <= 0
        ? 'both'
        : totalGallons <= 0
          ? 'fuel'
          : totalMiles <= 0
            ? 'miles'
            : null,
    netTaxCents: row.net_tax_cents,
    missingRates: lines.filter((line) => line.rateMissing).map((line) => line.state),
  };
}

export async function markFiled(ctx: Ctx, reportId: string, note: string | null): Promise<void> {
  const { data, error } = await ctx.db
    .from('ifta_reports')
    .update({ status: 'filed', filed_at: new Date().toISOString(), note })
    .eq('company_id', ctx.companyId)
    .eq('id', reportId)
    .neq('status', 'filed')
    .select('id, year, quarter')
    .maybeSingle();

  if (error) fail(error, 'That return could not be marked filed.');
  if (data === null) throw new ActionError('That return is already filed.');

  await audit.record(ctx, {
    action: 'ifta.filed',
    subjectType: 'ifta_report',
    subjectId: reportId,
    after: { quarter: quarterLabel({ year: data.year, quarter: data.quarter }), note },
  });
}

/** One field of a CSV, quoted so a comma cannot shift a column. */
function csvField(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/**
 * The return as a CSV, which is what every state's filing portal takes.
 *
 * Plain columns in the order a return asks for them. Tax is in dollars here,
 * not cents: this file is read by a person typing into a portal.
 */
export function iftaCsv(detail: IftaDetail): string {
  const header = [
    'Jurisdiction',
    'Miles',
    'Taxable gallons',
    'Tax-paid gallons',
    'Rate',
    'Tax due',
  ];

  const lines = [
    header.map(csvField).join(','),
    ...detail.quarter.lines.map((line) =>
      [
        csvField(line.state),
        csvField(line.miles.toFixed(1)),
        csvField(line.taxableGallons.toFixed(3)),
        csvField(line.purchasedGallons.toFixed(3)),
        csvField(line.rate === null ? '' : line.rate.toFixed(4)),
        csvField((line.taxCents / 100).toFixed(2)),
      ].join(','),
    ),
    [
      csvField('Total'),
      csvField(detail.quarter.totalMiles.toFixed(1)),
      csvField(''),
      csvField(detail.quarter.totalGallons.toFixed(3)),
      csvField(''),
      csvField((detail.quarter.netTaxCents / 100).toFixed(2)),
    ].join(','),
  ];

  return `${lines.join('\n')}\n`;
}
