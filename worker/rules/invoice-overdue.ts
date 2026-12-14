import type { Rule } from './types';
import { dayWords } from '../../src/domain/time';

/**
 * An invoice nobody has paid.
 *
 * docs/spec/spec.md, Event catalog — invoice.overdue: "Reminder email
 * drafted. Suggest: send."
 *
 * Suggest, not auto, and that is not squeamishness. A reminder is a letter to
 * somebody the carrier has to keep working with, and a broker who put a
 * cheque in the post yesterday does not want chasing by a computer. The card
 * carries what is owed and how late it is; a person decides to send it.
 *
 * The event payload has everything, because the job that raised it read all
 * of it. This rule fetches no facts and costs nothing.
 */
export const invoiceOverdueRule: Rule = {
  key: 'invoice.overdue.remind',
  handle: (event) => {
    const payload = event.payload;

    const number = typeof payload.invoiceNumber === 'string' ? payload.invoiceNumber : null;
    const bucket = typeof payload.bucket === 'string' ? payload.bucket : '1-30';
    const owedCents = typeof payload.owedCents === 'number' ? payload.owedCents : 0;
    const customerName = typeof payload.customerName === 'string' ? payload.customerName : null;
    const dueOn = typeof payload.dueOn === 'string' ? payload.dueOn : null;
    const dedupeKey =
      typeof payload.dedupeKey === 'string'
        ? payload.dedupeKey
        : `invoice.overdue:${event.subjectId}:${bucket}`;

    if (number === null || owedCents <= 0) return [];

    const owed = `$${(owedCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    const who = customerName ?? 'The customer';

    const howLate =
      bucket === '1-30'
        ? 'is past due'
        : bucket === '31-60'
          ? 'is over a month late'
          : bucket === '61-90'
            ? 'is over two months late'
            : 'is over three months late';

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: `Invoice ${number} ${howLate}`,
        detail: `${who} owes ${owed}${dueOn === null ? '' : `, due ${dayWords(dueOn)}`}. Open it to chase.`,
        dedupeKey,
        subjectType: 'invoice',
        subjectId: event.subjectId,
        actionName: 'open_invoice',
        actionParams: { invoiceId: event.subjectId },
      },
    ];
  },
};
