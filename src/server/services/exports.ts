import {
  booksAsIif,
  type Books,
  expensesCsv,
  invoicesCsv,
  paymentsCsv,
} from '@/domain/quickbooks';
import { expenseCategoryLabel } from '@/domain/expense-kinds';
import type { Ctx } from '../context';
import { fail } from '../db/errors';

/**
 * The books, as a file somebody else's accounting package can read.
 *
 * docs/spec/screens.md, row 29: "Spreadsheet import, CSV and QuickBooks
 * exports". The shapes are in src/domain/quickbooks.ts; this only gathers.
 *
 * What goes in: invoices that were actually sent, payments that were actually
 * received, and costs that were actually paid. Drafts and voids stay out — an
 * export is a statement about money that moved, and a draft invoice is not
 * one. A bookkeeper who finds a voided invoice in their ledger has to
 * reverse it by hand, so it is better never to send it.
 */
export async function books(ctx: Ctx, from: string, to: string): Promise<Books> {
  const [invoices, payments, expenses] = await Promise.all([
    ctx.db
      .from('invoices')
      .select('invoice_number, issued_on, due_on, total_cents, status, customers(name, payment_terms_days), invoice_lines(kind, description, amount_cents, seq)')
      .eq('company_id', ctx.companyId)
      .neq('status', 'draft')
      .is('voided_at', null)
      .gte('issued_on', from)
      .lte('issued_on', to)
      .order('issued_on')
      .limit(2_000),
    ctx.db
      .from('payments')
      .select('received_on, amount_cents, method, reference, customers(name)')
      .eq('company_id', ctx.companyId)
      .is('voided_at', null)
      .gte('received_on', from)
      .lte('received_on', to)
      .order('received_on')
      .limit(2_000),
    ctx.db
      .from('expenses')
      .select('spent_on, category, amount_cents, vendor, note, trucks(unit_number)')
      .eq('company_id', ctx.companyId)
      .gte('spent_on', from)
      .lte('spent_on', to)
      .order('spent_on')
      .limit(5_000),
  ]);

  if (invoices.error) fail(invoices.error, 'The invoices could not be read.');
  if (payments.error) fail(payments.error, 'The payments could not be read.');
  if (expenses.error) fail(expenses.error, 'The costs could not be read.');

  return {
    invoices: invoices.data.map((invoice) => ({
      number: invoice.invoice_number,
      // A customer deleted since does not stop the export; the bookkeeper
      // matches it by invoice number.
      customer: invoice.customers?.name ?? 'Unknown customer',
      issuedOn: invoice.issued_on,
      dueOn: invoice.due_on,
      terms: `Net ${invoice.customers?.payment_terms_days ?? 30}`,
      totalCents: invoice.total_cents,
      lines: [...invoice.invoice_lines]
        .sort((a, b) => a.seq - b.seq)
        .map((line) => ({
          kind: line.kind,
          description: line.description,
          amountCents: line.amount_cents,
        })),
    })),
    payments: payments.data.map((payment) => ({
      customer: payment.customers?.name ?? 'Unknown customer',
      receivedOn: payment.received_on,
      amountCents: payment.amount_cents,
      method: payment.method,
      reference: payment.reference ?? '',
    })),
    expenses: expenses.data.map((expense) => ({
      spentOn: expense.spent_on,
      category: expense.category,
      vendor: expense.vendor ?? 'Unknown payee',
      amountCents: expense.amount_cents,
      memo:
        [
          expense.note,
          expense.trucks?.unit_number === undefined ? null : `Unit ${expense.trucks.unit_number}`,
        ]
          .filter((part) => part != null && part !== '')
          .join(' · ') || expenseCategoryLabel(expense.category),
    })),
  };
}

export type ExportKind = 'iif' | 'invoices' | 'payments' | 'expenses';

export type Exported = {
  /** What the browser saves it as. */
  filename: string;
  mime: string;
  body: string;
  /** How many transactions are in it, for the line the screen prints. */
  count: number;
};

export async function exportBooks(
  ctx: Ctx,
  kind: ExportKind,
  from: string,
  to: string,
): Promise<Exported> {
  const all = await books(ctx, from, to);
  const window = `${from}-to-${to}`;

  if (kind === 'iif') {
    return {
      filename: `truckmates-quickbooks-${window}.iif`,
      mime: 'application/octet-stream',
      body: booksAsIif(all),
      count: all.invoices.length + all.payments.length + all.expenses.length,
    };
  }

  if (kind === 'invoices') {
    return {
      filename: `truckmates-invoices-${window}.csv`,
      mime: 'text/csv',
      body: invoicesCsv(all.invoices),
      count: all.invoices.length,
    };
  }

  if (kind === 'payments') {
    return {
      filename: `truckmates-payments-${window}.csv`,
      mime: 'text/csv',
      body: paymentsCsv(all.payments),
      count: all.payments.length,
    };
  }

  return {
    filename: `truckmates-expenses-${window}.csv`,
    mime: 'text/csv',
    body: expensesCsv(all.expenses),
    count: all.expenses.length,
  };
}
