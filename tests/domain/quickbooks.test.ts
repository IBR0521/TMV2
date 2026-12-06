import { describe, expect, it } from 'vitest';
import {
  ACCOUNTS,
  booksAsIif,
  buildIif,
  expenseEntry,
  expensesCsv,
  invoiceEntry,
  invoicesCsv,
  paymentEntry,
  paymentsCsv,
  qbDate,
} from '@/domain/quickbooks';

/**
 * The QuickBooks files, checked line by line.
 *
 * docs/build-plan.md, phase 8 item 9: "QuickBooks-ready CSV and IIF exports
 * for invoices, payments and expenses". An IIF file that does not balance is
 * worse than no file at all, so the test that matters most here is the one
 * that proves an unbalanced transaction is refused rather than written.
 */
const INVOICE = {
  number: '1042',
  customer: 'Northline Logistics',
  issuedOn: '2026-11-24',
  dueOn: '2026-12-24',
  terms: 'Net 30',
  totalCents: 288_000,
  lines: [
    { kind: 'linehaul', description: 'Memphis, TN to Dallas, TX', amountCents: 250_000 },
    { kind: 'fuel_surcharge', description: 'Fuel surcharge', amountCents: 38_000 },
  ],
};

const PAYMENT = {
  customer: 'Northline Logistics',
  receivedOn: '2026-12-01',
  amountCents: 288_000,
  method: 'check',
  reference: 'CHK-88214',
};

const EXPENSE = {
  spentOn: '2026-11-20',
  category: 'tolls',
  vendor: 'Oklahoma Turnpike',
  amountCents: 4_280,
  memo: 'Unit 104',
};

describe('qbDate', () => {
  it('writes a date the way QuickBooks reads one', () => {
    expect(qbDate('2026-11-24')).toBe('11/24/2026');
    expect(qbDate('2026-01-05T12:00:00Z')).toBe('01/05/2026');
  });

  it('refuses something that is not a date', () => {
    expect(() => qbDate('last Tuesday')).toThrow(/YYYY-MM-DD/);
  });
});

describe('an invoice', () => {
  it('puts the receivable up and each kind of charge in its own income account', () => {
    const entry = invoiceEntry(INVOICE);

    expect(entry.type).toBe('INVOICE');
    expect(entry.account).toBe(ACCOUNTS.receivable);
    expect(entry.amountCents).toBe(288_000);
    expect(entry.dueDate).toBe('2026-12-24');
    expect(entry.splits).toEqual([
      {
        account: 'Freight Income',
        memo: 'Memphis, TN to Dallas, TX',
        amountCents: -250_000,
      },
      { account: 'Fuel Surcharge Income', memo: 'Fuel surcharge', amountCents: -38_000 },
    ]);
  });

  it('sends a difference between the lines and the total to income rather than losing it', () => {
    const entry = invoiceEntry({ ...INVOICE, totalCents: 290_000 });

    expect(entry.splits).toHaveLength(3);
    expect(entry.splits[2]).toEqual({
      account: ACCOUNTS.income,
      memo: 'Rounding and tax',
      amountCents: -2_000,
    });

    const splits = entry.splits.reduce((total, split) => total + split.amountCents, 0);
    expect(entry.amountCents + splits).toBe(0);
  });
});

describe('a payment and a cost', () => {
  it('takes the receivable back down', () => {
    const entry = paymentEntry(PAYMENT);

    expect(entry.account).toBe(ACCOUNTS.undeposited);
    expect(entry.amountCents).toBe(288_000);
    expect(entry.splits[0]!.account).toBe(ACCOUNTS.receivable);
    expect(entry.splits[0]!.amountCents).toBe(-288_000);
  });

  it('takes money out of the bank and puts it in the right expense account', () => {
    const entry = expenseEntry(EXPENSE);

    expect(entry.type).toBe('CHECK');
    expect(entry.account).toBe(ACCOUNTS.bank);
    expect(entry.amountCents).toBe(-4_280);
    expect(entry.splits[0]!.account).toBe('Tolls');
    expect(entry.splits[0]!.amountCents).toBe(4_280);
  });

  it('files a repair under repairs, which is the account a bookkeeper expects', () => {
    expect(expenseEntry({ ...EXPENSE, category: 'repair' }).splits[0]!.account).toBe(
      'Repairs and Maintenance',
    );
    expect(expenseEntry({ ...EXPENSE, category: 'something else' }).splits[0]!.account).toBe(
      'Other Expenses',
    );
  });
});

describe('the IIF file', () => {
  it('opens with the three headers, and closes every transaction', () => {
    const text = booksAsIif({ invoices: [INVOICE], payments: [PAYMENT], expenses: [EXPENSE] });
    const lines = text.split('\r\n');

    expect(lines[0]!.startsWith('!TRNS\t')).toBe(true);
    expect(lines[1]!.startsWith('!SPL\t')).toBe(true);
    expect(lines[2]).toBe('!ENDTRNS');

    expect(lines.filter((line) => line.startsWith('TRNS\t'))).toHaveLength(3);
    expect(lines.filter((line) => line === 'ENDTRNS')).toHaveLength(3);

    // Tab-separated, dollars with two decimals, dates the American way.
    const invoiceLine = lines.find((line) => line.startsWith('TRNS\t'))!.split('\t');
    expect(invoiceLine[2]).toBe('INVOICE');
    expect(invoiceLine[3]).toBe('11/24/2026');
    expect(invoiceLine[4]).toBe('Accounts Receivable');
    expect(invoiceLine[6]).toBe('2880.00');
    expect(invoiceLine[7]).toBe('1042');
    expect(invoiceLine[9]).toBe('12/24/2026');
  });

  it('ends with a newline, because QuickBooks drops the last line without one', () => {
    expect(booksAsIif({ invoices: [INVOICE], payments: [], expenses: [] }).endsWith('\r\n')).toBe(
      true,
    );
  });

  it('refuses a transaction that does not balance', () => {
    expect(() =>
      buildIif([
        {
          type: 'INVOICE',
          date: '2026-11-24',
          account: ACCOUNTS.receivable,
          name: 'Northline Logistics',
          amountCents: 288_000,
          docNumber: '1042',
          memo: '',
          splits: [{ account: 'Freight Income', memo: 'Linehaul', amountCents: -250_000 }],
        },
      ]),
    ).toThrow(/does not balance/);
  });

  it('takes tabs and newlines out of a memo, which would shift every column after it', () => {
    const text = buildIif([
      {
        type: 'CHECK',
        date: '2026-11-20',
        account: ACCOUNTS.bank,
        name: 'Oklahoma\tTurnpike',
        amountCents: -4_280,
        docNumber: '',
        memo: 'Line one\nline two',
        splits: [{ account: 'Tolls', memo: 'Tolls', amountCents: 4_280 }],
      },
    ]);

    const line = text.split('\r\n').find((row) => row.startsWith('TRNS\t'))!.split('\t');
    expect(line[5]).toBe('Oklahoma Turnpike');
    expect(line[8]).toBe('Line one line two');
    expect(line).toHaveLength(10);
  });

  it('writes nothing but the headers when there is nothing to write', () => {
    expect(booksAsIif({ invoices: [], payments: [], expenses: [] }).split('\r\n')).toEqual([
      expect.stringContaining('!TRNS'),
      expect.stringContaining('!SPL'),
      '!ENDTRNS',
      '',
    ]);
  });
});

describe('the CSV files', () => {
  it('writes one row per invoice line, with the invoice repeated down them', () => {
    const rows = invoicesCsv([INVOICE]).trim().split('\n');

    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('"InvoiceNo","Customer"');
    expect(rows[1]).toBe(
      '"1042","Northline Logistics","11/24/2026","12/24/2026","Net 30","Freight Income","Memphis, TN to Dallas, TX","1","2500.00","2500.00"',
    );
    expect(rows[2]).toContain('"Fuel Surcharge Income"');
  });

  it('quotes a comma in a name, so it cannot shift a column', () => {
    const rows = paymentsCsv([{ ...PAYMENT, customer: 'Smith, Jones and Co' }]).trim().split('\n');
    expect(rows[1]).toContain('"Smith, Jones and Co"');
  });

  it('writes costs with the account already worked out', () => {
    const rows = expensesCsv([EXPENSE]).trim().split('\n');
    expect(rows[1]).toBe('"11/20/2026","Oklahoma Turnpike","Tolls","42.80","Unit 104"');
  });
});
