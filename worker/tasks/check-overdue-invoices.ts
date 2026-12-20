import type { Task } from 'graphile-worker';
import { agingBucket } from '../../src/domain/invoice';
import { todayInZone } from '../../src/server/clock';
import { serviceDb } from '../db';
import { everyRow } from '../every-row';

/**
 * The daily check for invoices nobody has paid.
 *
 * docs/spec/spec.md, Event catalog — invoice.overdue: "Daily job: past due
 * date. Reminder email drafted. Suggest: send."
 *
 * Overdue is never stored (CLAUDE.md rule 3), so this marks nothing: it reads
 * the invoices against today and raises an event for the ones that have gone
 * past. The card is produced by worker/rules like every other.
 *
 * One card per invoice per bucket. An invoice going from "1-30" to "31-60" is
 * worth saying again — it has got worse — but the same invoice at the same
 * age every morning for a month is how a carrier learns to ignore Today. A
 * card already raised in any state, dismissed included, is skipped.
 *
 * Today is read in each carrier's own zone: an invoice due on the 30th is due
 * on the 30th at their office.
 */
export const checkOverdueInvoices: Task = async (_payload, helpers) => {
  const db = serviceDb();

  const { data: companies, error } = await everyRow((from, to) =>
    db.from('companies').select('id, timezone').is('archived_at', null).order('id', { ascending: true }).range(from, to),
  );

  if (error) throw new Error(`companies: ${error.message}`);

  let raised = 0;

  for (const company of companies ?? []) {
    const today = todayInZone(company.timezone);

    const { data: invoices, error: invoiceError } = await db
      .from('invoices')
      .select('id, invoice_number, customer_id, due_on, total_cents')
      .eq('company_id', company.id)
      .in('status', ['sent', 'partly_paid'])
      .lt('due_on', today);

    if (invoiceError) throw new Error(`invoices: ${invoiceError.message}`);
    if (invoices === null || invoices.length === 0) continue;

    for (const invoice of invoices) {
      const bucket = agingBucket(invoice.due_on, today);
      const dedupeKey = `invoice.overdue:${invoice.id}:${bucket}`;

      const { data: already, error: cardError } = await db
        .from('suggestions')
        .select('id')
        .eq('company_id', company.id)
        .eq('dedupe_key', dedupeKey)
        .maybeSingle();

      if (cardError) throw new Error(`suggestions: ${cardError.message}`);
      if (already !== null) continue;

      // What is actually still owed, rather than what was billed: a broker
      // who part-paid is chased for the rest, not for the whole invoice.
      const { data: paid } = await db
        .from('payment_allocations')
        .select('amount_cents, payments!inner(voided_at)')
        .eq('company_id', company.id)
        .eq('invoice_id', invoice.id)
        .is('payments.voided_at', null);

      const paidCents = (paid ?? []).reduce((total, row) => total + row.amount_cents, 0);
      const owedCents = invoice.total_cents - paidCents;
      if (owedCents <= 0) continue;

      const { data: customer } = await db
        .from('customers')
        .select('name, billing_email')
        .eq('company_id', company.id)
        .eq('id', invoice.customer_id ?? '')
        .maybeSingle();

      const { data: event, error: eventError } = await db
        .from('events')
        .insert({
          company_id: company.id,
          type: 'invoice.overdue',
          subject_type: 'invoice',
          subject_id: invoice.id,
          actor_type: 'system',
          job_queued: true,
          payload: {
            invoiceNumber: invoice.invoice_number,
            dueOn: invoice.due_on,
            bucket,
            owedCents,
            customerName: customer?.name ?? null,
            billingEmail: customer?.billing_email ?? null,
            dedupeKey,
          },
        })
        .select('id')
        .single();

      if (eventError) throw new Error(`events: ${eventError.message}`);

      await helpers.addJob('process_event', {
        event_id: event.id,
        company_id: company.id,
        type: 'invoice.overdue',
      });
      raised += 1;
    }
  }

  if (raised > 0) helpers.logger.info(`overdue invoices: raised ${raised} event(s)`);
};
