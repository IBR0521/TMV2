import { describe, expect, it } from 'vitest';
import { payRecord, paySpeedLabel, type SettledInvoice } from '@/domain/pay-speed';

/**
 * The broker scorecard (docs/build-plan.md, phase 5 step 7). What a carrier
 * wants from it is one sentence at booking time: is this broker going to sit
 * on my money.
 */
const TODAY = '2026-11-29';

const invoice = (over: Partial<SettledInvoice> = {}): SettledInvoice => ({
  issuedOn: '2026-10-01',
  paidOn: '2026-10-31',
  dueOn: '2026-10-31',
  owedCents: 0,
  ...over,
});

describe('a customer nobody has been paid by yet', () => {
  it('says so rather than guessing', () => {
    const record = payRecord([], TODAY, 30);

    expect(record.verdict).toBe('no history');
    expect(record.averageDays).toBeNull();
    expect(record.words).toBe('They have not paid an invoice yet.');
    expect(paySpeedLabel(record)).toBe('—');
  });

  it('will not call two invoices a pattern', () => {
    const record = payRecord([invoice(), invoice()], TODAY, 30);

    expect(record.verdict).toBe('no history');
    expect(record.words).toContain('too few to say');
  });
});

describe('a broker who pays on their terms', () => {
  it('is on time, and the words say so', () => {
    const record = payRecord(
      [
        invoice({ issuedOn: '2026-09-01', paidOn: '2026-10-01' }),
        invoice({ issuedOn: '2026-09-10', paidOn: '2026-10-09' }),
        invoice({ issuedOn: '2026-09-20', paidOn: '2026-10-21' }),
      ],
      TODAY,
      30,
    );

    expect(record.paidCount).toBe(3);
    expect(record.averageDays).toBe(30);
    expect(record.verdict).toBe('on time');
    expect(record.words).toBe('Pays in 30 days, on terms of 30.');
  });

  it('is judged against their own terms, not ours', () => {
    const forty = [
      invoice({ issuedOn: '2026-09-01', paidOn: '2026-10-11' }),
      invoice({ issuedOn: '2026-09-02', paidOn: '2026-10-12' }),
      invoice({ issuedOn: '2026-09-03', paidOn: '2026-10-13' }),
    ];

    // Forty days on net 45 is early; the same forty days on net 15 is slow.
    expect(payRecord(forty, TODAY, 45).verdict).toBe('on time');
    expect(payRecord(forty, TODAY, 15).verdict).toBe('slow');
  });
});

describe('a broker who sits on it', () => {
  const slow = [
    invoice({ issuedOn: '2026-08-01', paidOn: '2026-09-20' }),
    invoice({ issuedOn: '2026-08-05', paidOn: '2026-09-28' }),
    invoice({ issuedOn: '2026-08-10', paidOn: '2026-09-25' }),
  ];

  it('is flagged, with how far over they run', () => {
    const record = payRecord(slow, TODAY, 30);

    expect(record.verdict).toBe('slow');
    expect(record.averageDays).toBe(50);
    expect(record.slowestDays).toBe(54);
    expect(record.words).toBe('Takes 50 days on terms of 30 — 20 over.');
  });

  it('counts what they are sitting on right now', () => {
    const record = payRecord(
      [...slow, invoice({ dueOn: '2026-11-01', paidOn: null, owedCents: 252_000 })],
      TODAY,
      30,
    );

    expect(record.overdueCount).toBe(1);
    expect(record.overdueCents).toBe(252_000);
  });

  it('does not count an invoice that is not due yet', () => {
    const record = payRecord(
      [...slow, invoice({ dueOn: '2026-12-20', paidOn: null, owedCents: 100_000 })],
      TODAY,
      30,
    );

    expect(record.overdueCount).toBe(0);
  });
});

describe('a few days either way', () => {
  it('is not worth flagging, because freight is paid in batch runs', () => {
    const record = payRecord(
      [
        invoice({ issuedOn: '2026-09-01', paidOn: '2026-10-02' }),
        invoice({ issuedOn: '2026-09-02', paidOn: '2026-10-04' }),
        invoice({ issuedOn: '2026-09-03', paidOn: '2026-10-03' }),
      ],
      TODAY,
      30,
    );

    expect(record.averageDays).toBe(31);
    expect(record.verdict).toBe('on time');
  });

  it('becomes "a little late" before it becomes slow', () => {
    const record = payRecord(
      [
        invoice({ issuedOn: '2026-09-01', paidOn: '2026-10-06' }),
        invoice({ issuedOn: '2026-09-02', paidOn: '2026-10-07' }),
        invoice({ issuedOn: '2026-09-03', paidOn: '2026-10-08' }),
      ],
      TODAY,
      30,
    );

    expect(record.averageDays).toBe(35);
    expect(record.verdict).toBe('a little late');
  });
});

describe('a part-paid invoice', () => {
  it('is not a paid one, however much has arrived', () => {
    const record = payRecord(
      [
        invoice({ issuedOn: '2026-09-01', paidOn: '2026-10-01' }),
        invoice({ issuedOn: '2026-09-02', paidOn: '2026-10-02' }),
        invoice({ issuedOn: '2026-09-03', paidOn: '2026-10-03', owedCents: 50_000 }),
      ],
      TODAY,
      30,
    );

    expect(record.paidCount).toBe(2);
    expect(record.verdict).toBe('no history');
  });
});
