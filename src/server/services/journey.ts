import {
  loadJourney,
  type InvoiceStage,
  type Journey,
  type JourneyFacts,
  type SettlementStage,
} from '@/domain/journey';
import type { LoadStatus } from '@/domain/load';
import { wallClockOf } from '@/domain/time';
import type { Ctx } from '../context';
import { fail } from '../db/errors';

/**
 * The facts behind each load's progress line, read where they live:
 * the trip from the load's audit history and its stops, the money from invoices and payments,
 * the driver's pay from settlement lines. Nothing is stored on the load
 * (CLAUDE.md rule 3); src/domain/journey.ts decides what the steps say.
 *
 * Instants become days on the carrier's own calendar here, so a load
 * delivered at 11pm in Chicago is delivered that day, not the next one in UTC.
 */
export async function journeys(
  ctx: Ctx,
  loads: { id: string; status: LoadStatus; createdAt?: string }[],
): Promise<Map<string, Journey>> {
  const out = new Map<string, Journey>();
  if (loads.length === 0) return out;
  const ids = loads.map((load) => load.id);

  const [company, events, stops, invoiceLines, settlementLines] = await Promise.all([
    ctx.db.from('companies').select('timezone').eq('id', ctx.companyId).single(),
    // The audit log, not events: it is what the load's own Timeline reads,
    // so the two always agree, and it has every move, made by hand or not.
    ctx.db
      .from('audit_log')
      .select('action, subject_id, created_at')
      .eq('company_id', ctx.companyId)
      .in('action', ['load.created', 'load.booked', 'load.dispatched', 'load.delivered'])
      .in('subject_id', ids)
      .order('created_at', { ascending: true }),
    ctx.db
      .from('load_stops')
      .select('load_id, seq, type, arrived_at, departed_at')
      .eq('company_id', ctx.companyId)
      .in('load_id', ids)
      .order('seq', { ascending: true }),
    ctx.db
      .from('invoice_lines')
      .select('load_id, invoice_id')
      .eq('company_id', ctx.companyId)
      .in('load_id', ids),
    ctx.db
      .from('settlement_lines')
      .select('load_id, settlement_id')
      .eq('company_id', ctx.companyId)
      .eq('kind', 'earning')
      .in('load_id', ids),
  ]);

  if (company.error) fail(company.error, 'This company could not be read.');
  if (events.error) fail(events.error, 'The load history could not be read.');
  if (stops.error) fail(stops.error, 'The stops could not be read.');
  if (invoiceLines.error) fail(invoiceLines.error, 'The invoices could not be read.');
  if (settlementLines.error) fail(settlementLines.error, 'The settlements could not be read.');

  const zone = company.data.timezone;
  const today = (wallClockOf(new Date().toISOString(), zone) ?? new Date().toISOString()).slice(0, 10);
  const day = (instant: string | null | undefined): string | null =>
    instant == null ? null : wallClockOf(instant, zone)?.slice(0, 10) ?? null;

  const invoiceIds = [...new Set(invoiceLines.data.map((line) => line.invoice_id))];
  const settlementIds = [...new Set(settlementLines.data.map((line) => line.settlement_id))];

  const [invoices, allocations, settlements] = await Promise.all([
    invoiceIds.length === 0
      ? { data: [], error: null }
      : ctx.db
          .from('invoices')
          .select('id, status, issued_on, sent_at, due_on')
          .eq('company_id', ctx.companyId)
          .neq('status', 'void')
          .in('id', invoiceIds),
    invoiceIds.length === 0
      ? { data: [], error: null }
      : ctx.db
          .from('payment_allocations')
          .select('invoice_id, payments(received_on, voided_at)')
          .eq('company_id', ctx.companyId)
          .in('invoice_id', invoiceIds),
    settlementIds.length === 0
      ? { data: [], error: null }
      : ctx.db
          .from('settlements')
          .select('id, status, approved_at, paid_at')
          .eq('company_id', ctx.companyId)
          .neq('status', 'void')
          .in('id', settlementIds),
  ]);

  if (invoices.error) fail(invoices.error, 'The invoices could not be read.');
  if (allocations.error) fail(allocations.error, 'The payments could not be read.');
  if (settlements.error) fail(settlements.error, 'The settlements could not be read.');

  // The last payment that counts towards each invoice.
  const lastPaid = new Map<string, string>();
  for (const allocation of allocations.data) {
    const payment = allocation.payments;
    if (payment === null || payment.voided_at !== null) continue;
    const before = lastPaid.get(allocation.invoice_id);
    if (before === undefined || payment.received_on > before) lastPaid.set(allocation.invoice_id, payment.received_on);
  }

  const invoiceById = new Map(invoices.data.map((row) => [row.id, row] as const));
  const settlementById = new Map(settlements.data.map((row) => [row.id, row] as const));

  // Created and booked are the first time; dispatched and delivered the last
  // (an unassign and a second dispatch means the second one is what held).
  const eventDay = new Map<string, string>();
  for (const event of events.data) {
    if (event.subject_id === null) continue;
    const key = `${event.subject_id}:${event.action}`;
    if ((event.action === 'load.booked' || event.action === 'load.created') && eventDay.has(key)) continue;
    eventDay.set(key, event.created_at);
  }

  const stopsByLoad = new Map<string, typeof stops.data>();
  for (const stop of stops.data) {
    stopsByLoad.set(stop.load_id, [...(stopsByLoad.get(stop.load_id) ?? []), stop]);
  }

  // A load sits on one live invoice and one live settlement at most; if
  // a correction put it on two, the furthest along is the one that counts.
  const invoiceRank: Record<InvoiceStage, number> = { draft: 0, sent: 1, partly_paid: 2, paid: 3 };
  const settlementRank: Record<SettlementStage, number> = { draft: 0, approved: 1, paid: 2 };

  for (const load of loads) {
    const own = stopsByLoad.get(load.id) ?? [];
    const firstPickup = own.find((stop) => stop.type === 'pickup');
    const deliveries = own.filter((stop) => stop.type === 'delivery');
    const lastDelivery = deliveries[deliveries.length - 1];

    let invoice: JourneyFacts['invoice'] = null;
    for (const line of invoiceLines.data) {
      if (line.load_id !== load.id) continue;
      const row = invoiceById.get(line.invoice_id);
      if (row === undefined || row.status === 'void') continue;
      const stage = row.status as InvoiceStage;
      if (invoice !== null && invoiceRank[invoice.stage] >= invoiceRank[stage]) continue;
      invoice = {
        stage,
        issuedOn: row.issued_on,
        sentOn: day(row.sent_at),
        dueOn: row.due_on,
        paidOn: stage === 'paid' ? lastPaid.get(row.id) ?? null : null,
      };
    }

    let settlement: JourneyFacts['settlement'] = null;
    for (const line of settlementLines.data) {
      if (line.load_id !== load.id) continue;
      const row = settlementById.get(line.settlement_id);
      if (row === undefined || row.status === 'void') continue;
      const stage = row.status as SettlementStage;
      if (settlement !== null && settlementRank[settlement.stage] >= settlementRank[stage]) continue;
      settlement = { stage, approvedOn: day(row.approved_at), paidOn: day(row.paid_at) };
    }

    out.set(
      load.id,
      loadJourney({
        status: load.status,
        // A load typed in as booked was booked when it was created.
        bookedOn: day(
          eventDay.get(`${load.id}:load.booked`) ?? eventDay.get(`${load.id}:load.created`) ?? load.createdAt,
        ),
        dispatchedOn: day(eventDay.get(`${load.id}:load.dispatched`)),
        pickedUpOn: day(firstPickup?.departed_at),
        deliveredOn: day(
          eventDay.get(`${load.id}:load.delivered`) ?? lastDelivery?.departed_at ?? lastDelivery?.arrived_at,
        ),
        invoice,
        settlement,
        today,
      }),
    );
  }

  return out;
}
