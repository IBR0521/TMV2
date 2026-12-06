/**
 * Handing the books to QuickBooks.
 *
 * Pure: no database, no network, no clock. The gathering is in
 * src/server/services/exports.ts; everything about the file format lives
 * here, where it can be checked a line at a time.
 *
 * docs/spec/spec.md, External services: "QuickBooks API → CSV/IIF export".
 * TruckMates does not talk to QuickBooks and never will — an accounting
 * integration is a second set of books to keep in step, and a carrier whose
 * two systems disagree trusts neither. It writes files their bookkeeper
 * imports, which is what the bookkeeper already does with everything else.
 *
 * Two shapes, because there are two QuickBooks:
 *  - IIF, tab-separated, for QuickBooks Desktop. Every transaction is a TRNS
 *    line, one or more SPL lines, and ENDTRNS, and the amounts must sum to
 *    zero or QuickBooks takes the file and quietly makes a mess.
 *  - CSV, for QuickBooks Online and for a bookkeeper who would rather read
 *    it than import it.
 */
import { csv, dollars } from './reports';

/**
 * The accounts the export posts to.
 *
 * Conventional QuickBooks names, because a carrier's chart of accounts is
 * theirs and TruckMates has no business holding a copy of it. QuickBooks
 * offers to create an account it does not recognise on import, and a
 * bookkeeper renames them once.
 */
export const ACCOUNTS = {
  receivable: 'Accounts Receivable',
  income: 'Freight Income',
  undeposited: 'Undeposited Funds',
  bank: 'Checking',
} as const;

/** Which income account each kind of charge belongs to. */
const INCOME_ACCOUNTS: Record<string, string> = {
  linehaul: 'Freight Income',
  fuel_surcharge: 'Fuel Surcharge Income',
  detention: 'Detention Income',
  lumper: 'Lumper Reimbursement',
  layover: 'Layover Income',
  tonu: 'Freight Income',
  other: 'Freight Income',
};

export function incomeAccountFor(kind: string): string {
  return INCOME_ACCOUNTS[kind] ?? ACCOUNTS.income;
}

/** Which expense account each kind of cost belongs to. */
const EXPENSE_ACCOUNTS: Record<string, string> = {
  fuel: 'Fuel',
  tolls: 'Tolls',
  scales: 'Scales',
  repair: 'Repairs and Maintenance',
  tires: 'Tires',
  permits: 'Permits and Licenses',
  insurance: 'Insurance',
  lumper: 'Lumper Fees',
  parking: 'Parking',
  supplies: 'Supplies',
  other: 'Other Expenses',
};

export function expenseAccountFor(category: string): string {
  return EXPENSE_ACCOUNTS[category] ?? EXPENSE_ACCOUNTS.other!;
}

// ---------------------------------------------------------------------------
// IIF
// ---------------------------------------------------------------------------
/** QuickBooks reads dates as MM/DD/YYYY, in the file's own words. */
export function qbDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error(`qbDate: expected YYYY-MM-DD, got "${iso}"`);
  }
  return `${month}/${day}/${year}`;
}

/**
 * Anything that would break a tab-separated file, taken out.
 *
 * IIF has no quoting worth the name: a tab or a newline inside a memo shifts
 * every column after it, and the import either fails or, worse, succeeds
 * against the wrong accounts.
 */
export function iifField(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ').trim();
}

export type Split = {
  account: string;
  memo: string;
  /** Signed as QuickBooks wants it: the other side of the TRNS line. */
  amountCents: number;
};

export type Entry = {
  /** INVOICE, PAYMENT or CHECK: the three a carrier actually produces. */
  type: 'INVOICE' | 'PAYMENT' | 'CHECK';
  date: string;
  /** The account the TRNS line posts to. */
  account: string;
  /** The customer or the vendor. */
  name: string;
  amountCents: number;
  docNumber: string;
  memo: string;
  /** Invoices only. */
  dueDate?: string;
  splits: Split[];
};

const TRNS_HEADER =
  '!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tDUEDATE';
const SPL_HEADER = '!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tMEMO';
const ENDTRNS_HEADER = '!ENDTRNS';

/**
 * A set of transactions as an IIF file.
 *
 * Refuses an entry whose splits do not cancel its TRNS line. QuickBooks will
 * import an unbalanced transaction and put the difference somewhere of its
 * own choosing, which is a worse outcome than a refused export: the carrier
 * would find it at the year end, if at all.
 */
export function buildIif(entries: readonly Entry[]): string {
  const lines: string[] = [TRNS_HEADER, SPL_HEADER, ENDTRNS_HEADER];

  for (const entry of entries) {
    const splitTotal = entry.splits.reduce((total, split) => total + split.amountCents, 0);

    if (entry.amountCents + splitTotal !== 0) {
      throw new Error(
        `buildIif: ${entry.type} ${entry.docNumber} does not balance — `
        + `${entry.amountCents} against ${splitTotal}`,
      );
    }

    lines.push(
      [
        'TRNS',
        '',
        entry.type,
        qbDate(entry.date),
        iifField(entry.account),
        iifField(entry.name),
        dollars(entry.amountCents),
        iifField(entry.docNumber),
        iifField(entry.memo),
        entry.dueDate === undefined ? '' : qbDate(entry.dueDate),
      ].join('\t'),
    );

    for (const split of entry.splits) {
      lines.push(
        [
          'SPL',
          '',
          entry.type,
          qbDate(entry.date),
          iifField(split.account),
          iifField(entry.name),
          dollars(split.amountCents),
          iifField(split.memo),
        ].join('\t'),
      );
    }

    lines.push('ENDTRNS');
  }

  // QuickBooks wants CRLF and a final newline; without them the last
  // transaction is sometimes dropped.
  return `${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// The three things a carrier exports
// ---------------------------------------------------------------------------
export type InvoiceLine = { kind: string; description: string; amountCents: number };

export type InvoiceOut = {
  number: string;
  customer: string;
  issuedOn: string;
  dueOn: string;
  terms: string;
  totalCents: number;
  lines: readonly InvoiceLine[];
};

export type PaymentOut = {
  customer: string;
  receivedOn: string;
  amountCents: number;
  method: string;
  reference: string;
};

export type ExpenseOut = {
  spentOn: string;
  category: string;
  vendor: string;
  amountCents: number;
  memo: string;
};

/**
 * An invoice: receivable up, income down.
 *
 * The lines are the invoice's own, so a $2,500 run with a $380 fuel surcharge
 * lands in two income accounts rather than one lump the bookkeeper has to
 * split again.
 */
export function invoiceEntry(invoice: InvoiceOut): Entry {
  const splits = invoice.lines.map((line) => ({
    account: incomeAccountFor(line.kind),
    memo: line.description,
    amountCents: -line.amountCents,
  }));

  const lineTotal = invoice.lines.reduce((total, line) => total + line.amountCents, 0);

  // An invoice whose lines do not add up to its total is a rounding or a tax
  // difference; it goes to income rather than unbalancing the file.
  if (lineTotal !== invoice.totalCents) {
    splits.push({
      account: ACCOUNTS.income,
      memo: 'Rounding and tax',
      amountCents: -(invoice.totalCents - lineTotal),
    });
  }

  return {
    type: 'INVOICE',
    date: invoice.issuedOn,
    account: ACCOUNTS.receivable,
    name: invoice.customer,
    amountCents: invoice.totalCents,
    docNumber: invoice.number,
    memo: `TruckMates invoice ${invoice.number}`,
    dueDate: invoice.dueOn,
    splits,
  };
}

/** A payment: money in, receivable down. */
export function paymentEntry(payment: PaymentOut): Entry {
  return {
    type: 'PAYMENT',
    date: payment.receivedOn,
    account: ACCOUNTS.undeposited,
    name: payment.customer,
    amountCents: payment.amountCents,
    docNumber: payment.reference,
    memo: `Payment by ${payment.method}`,
    splits: [
      {
        account: ACCOUNTS.receivable,
        memo: `Payment by ${payment.method}`,
        amountCents: -payment.amountCents,
      },
    ],
  };
}

/** A cost: bank down, expense up. */
export function expenseEntry(expense: ExpenseOut): Entry {
  return {
    type: 'CHECK',
    date: expense.spentOn,
    account: ACCOUNTS.bank,
    name: expense.vendor,
    amountCents: -expense.amountCents,
    docNumber: '',
    memo: expense.memo,
    splits: [
      {
        account: expenseAccountFor(expense.category),
        memo: expense.memo,
        amountCents: expense.amountCents,
      },
    ],
  };
}

export type Books = {
  invoices: readonly InvoiceOut[];
  payments: readonly PaymentOut[];
  expenses: readonly ExpenseOut[];
};

/** All three, in the order a bookkeeper posts them. */
export function booksAsIif(books: Books): string {
  return buildIif([
    ...books.invoices.map(invoiceEntry),
    ...books.payments.map(paymentEntry),
    ...books.expenses.map(expenseEntry),
  ]);
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------
/**
 * Invoices as QuickBooks Online's importer wants them: one row per line, with
 * the invoice's own details repeated down the rows it owns, which is how that
 * importer tells one invoice from the next.
 */
export function invoicesCsv(invoices: readonly InvoiceOut[]): string {
  return csv(
    [
      'InvoiceNo',
      'Customer',
      'InvoiceDate',
      'DueDate',
      'Terms',
      'Item(Product/Service)',
      'ItemDescription',
      'ItemQuantity',
      'ItemRate',
      'ItemAmount',
    ],
    invoices.flatMap((invoice) =>
      invoice.lines.map((line) => [
        invoice.number,
        invoice.customer,
        qbDate(invoice.issuedOn),
        qbDate(invoice.dueOn),
        invoice.terms,
        incomeAccountFor(line.kind),
        line.description,
        1,
        dollars(line.amountCents),
        dollars(line.amountCents),
      ]),
    ),
  );
}

export function paymentsCsv(payments: readonly PaymentOut[]): string {
  return csv(
    ['Date', 'Customer', 'Amount', 'Method', 'Reference', 'Account'],
    payments.map((payment) => [
      qbDate(payment.receivedOn),
      payment.customer,
      dollars(payment.amountCents),
      payment.method,
      payment.reference,
      ACCOUNTS.undeposited,
    ]),
  );
}

export function expensesCsv(expenses: readonly ExpenseOut[]): string {
  return csv(
    ['Date', 'Payee', 'Account', 'Amount', 'Memo'],
    expenses.map((expense) => [
      qbDate(expense.spentOn),
      expense.vendor,
      expenseAccountFor(expense.category),
      dollars(expense.amountCents),
      expense.memo,
    ]),
  );
}
