import { daysBetween } from '@/domain/journey';
import { shortDay, wallClockOf } from '@/domain/time';
import type { Ctx } from '../context';
import { fail } from '../db/errors';
import { journeys } from './journey';
import type { Suggestion } from './suggestions';

/**
 * Work that has fallen through a gap: things nobody did, rather than things
 * that happened (docs/platform-ui-plan.md, part 2).
 *
 * Worked out from the records each time Today is read, the way "overdue" is,
 * so a gap goes away the moment it is closed and never needs dismissing.
 * Overdue invoices are not here: the worker already puts a card on Today for
 * each one every morning.
 *
 * - Delivered and not invoiced after a day (or drafted and never sent).
 * - Delivered with no POD, while the customer has still to pay.
 * - A week's settlement still a draft two days after the week ended.
 */
export type Gap = {
  key: string;
  label: string;
  title: string;
  detail: string;
  /** Do something (runs a service), or go somewhere. */
  action: { kind: 'invoice_load'; loadId: string; label: string } | { kind: 'link'; href: string; label: string };
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ago = (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

export async function gaps(ctx: Ctx, open: Suggestion[]): Promise<Gap[]> {
  const [company, loads, settlements] = await Promise.all([
    ctx.db.from('companies').select('timezone').eq('id', ctx.companyId).single(),
    ctx.db
      .from('loads')
      .select('id, load_number, status, customer_id, created_at')
      .eq('company_id', ctx.companyId)
      .eq('status', 'delivered'),
    ctx.db
      .from('settlements')
      .select('id, driver_id, period_start, period_end, net_cents')
      .eq('company_id', ctx.companyId)
      .eq('status', 'draft'),
  ]);

  if (company.error) fail(company.error, 'This company could not be read.');
  if (loads.error) fail(loads.error, 'The loads could not be read.');
  if (settlements.error) fail(settlements.error, 'The settlements could not be read.');

  const today = (wallClockOf(new Date().toISOString(), company.data.timezone) ?? '').slice(0, 10);
  const loadIds = loads.data.map((load) => load.id);
  const driverIds = [...new Set(settlements.data.map((row) => row.driver_id))];
  const customerIds = [...new Set(loads.data.flatMap((load) => (load.customer_id === null ? [] : [load.customer_id])))];

  const none = { data: [], error: null };
  const [progress, pods, lines, customers, drivers] = await Promise.all([
    journeys(
      ctx,
      loads.data.map((load) => ({ id: load.id, status: load.status, createdAt: load.created_at })),
    ),
    loadIds.length === 0
      ? none
      : ctx.db.from('documents').select('load_id').eq('company_id', ctx.companyId).eq('kind', 'pod').in('load_id', loadIds),
    loadIds.length === 0
      ? none
      : ctx.db
          .from('invoice_lines')
          .select('load_id, invoice_id, invoices(status)')
          .eq('company_id', ctx.companyId)
          .in('load_id', loadIds),
    customerIds.length === 0
      ? none
      : ctx.db.from('customers').select('id, name').eq('company_id', ctx.companyId).in('id', customerIds),
    driverIds.length === 0
      ? none
      : ctx.db.from('drivers').select('id, name').eq('company_id', ctx.companyId).in('id', driverIds),
  ]);

  if (pods.error) fail(pods.error, 'The paperwork could not be read.');
  if (lines.error) fail(lines.error, 'The invoices could not be read.');
  if (customers.error) fail(customers.error, 'The customers could not be read.');
  if (drivers.error) fail(drivers.error, 'The drivers could not be read.');

  const withPod = new Set(pods.data.map((row) => row.load_id));
  const draftInvoice = new Map<string, string>();
  for (const line of lines.data) {
    if (line.load_id !== null && line.invoices?.status === 'draft') draftInvoice.set(line.load_id, line.invoice_id);
  }
  const customerName = new Map(customers.data.map((row) => [row.id, row.name] as const));
  const driverName = new Map(drivers.data.map((row) => [row.id, row.name] as const));

  // A card the worker already put up for the same load says the same thing.
  const carded = new Set(open.filter((card) => card.subjectType === 'load').map((card) => card.subjectId));

  const found: Gap[] = [];
  const ordered = [...loads.data].sort((a, b) => a.load_number.localeCompare(b.load_number, 'en', { numeric: true }));

  for (const load of ordered) {
    const journey = progress.get(load.id);
    if (journey === undefined) continue;
    const step = (key: string) => journey.steps.find((s) => s.key === key);
    const deliveredOn = step('delivered')?.on ?? null;
    const days = deliveredOn === null ? 0 : daysBetween(deliveredOn, today);
    const who = load.customer_id === null ? null : customerName.get(load.customer_id) ?? null;
    const title = who === null ? `Load #${load.load_number}` : `Load #${load.load_number} · ${who}`;
    const delivered = deliveredOn === null ? 'Delivered' : `Delivered ${shortDay(deliveredOn)}, ${ago(days)}`;

    const noPod = !withPod.has(load.id) && step('paid')?.state !== 'done';
    const notInvoiced = step('invoiced')?.state === 'late' && !carded.has(load.id);

    // Both at once is one job in order: the POD first, since the invoice
    // packet needs it. One row, not two for the same load.
    if (notInvoiced && noPod) {
      found.push({
        // A POD row first: anyone in the office can chase a POD.
        key: `pod:${load.id}`,
        label: 'Not invoiced, no POD',
        title,
        detail: `${delivered}. Get the POD, then invoice.`,
        action: { kind: 'link', href: `/loads/${load.id}`, label: 'Open load' },
      });
      continue;
    }

    if (notInvoiced) {
      const draft = draftInvoice.get(load.id);
      found.push({
        key: `invoice:${load.id}`,
        label: draft === undefined ? 'Not invoiced' : 'Invoice not sent',
        title,
        detail: draft === undefined ? delivered : `${delivered}. The draft is waiting.`,
        action:
          draft === undefined
            ? { kind: 'invoice_load', loadId: load.id, label: 'Create invoice' }
            : { kind: 'link', href: `/billing/invoices/${draft}`, label: 'Send invoice' },
      });
    }

    if (noPod) {
      found.push({
        key: `pod:${load.id}`,
        label: 'POD missing',
        title,
        detail: `${delivered}. Brokers pay on the POD.`,
        action: { kind: 'link', href: `/loads/${load.id}`, label: 'Open load' },
      });
    }
  }

  for (const settlement of settlements.data) {
    const waiting = daysBetween(settlement.period_end, today);
    if (waiting < 2) continue;
    const name = driverName.get(settlement.driver_id) ?? 'A driver';
    found.push({
      key: `settlement:${settlement.id}`,
      label: 'Pay to approve',
      title: `${name} · ${shortDay(settlement.period_start)} – ${shortDay(settlement.period_end)}`,
      detail: `Week ended ${plural(waiting, 'day')} ago, still a draft.`,
      action: { kind: 'link', href: `/pay/${settlement.id}`, label: 'Review pay' },
    });
  }

  return found;
}
