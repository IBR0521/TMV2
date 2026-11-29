import type { Rule } from './types';

/**
 * A delivered load becomes an invoice.
 *
 * docs/spec/spec.md, Event catalog — load.delivered: "Invoice drafted with
 * documents attached. Auto draft, suggest: send to broker or factor."
 *
 * Drafting is automatic because it is arithmetic: the load's billable charges
 * are the invoice's lines, and a draft nobody sends has cost nobody anything.
 * Sending is never automatic — that is a bill going to a customer, and it
 * stays a decision somebody makes.
 *
 * A load with nothing billable on it produces no invoice and no card. That is
 * not a mistake to report: a carrier running a load for nothing has their own
 * reasons.
 */
export const loadDeliveredRule: Rule = {
  key: 'load.delivered.invoice',
  needs: 'delivered_load',
  handle: (_event, facts) => {
    const load = facts?.delivered ?? null;
    if (load === null || load.loadId === null) return [];
    if (load.alreadyInvoiced) return [];
    if (load.billableCents <= 0) return [];

    const number = load.loadNumber === null ? 'A load' : `#${load.loadNumber}`;
    const who = load.customerName ?? 'the customer';

    return [
      {
        kind: 'auto',
        actionName: 'draft_invoice',
        actionParams: { loadId: load.loadId },
        audit: 'invoice.created',
        subjectType: 'load',
        subjectId: load.loadId,
        // Undoing a drafted invoice is voiding it; the load id is what finds
        // it, since the invoice did not exist when this was written.
        undo: { actionName: 'void_invoice', loadId: load.loadId },
        asCard: {
          title: `${number} is delivered and ready to invoice`,
          detail: `Accepting drafts the invoice to ${who} from its charges.`,
          dedupeKey: `load.delivered.invoice:${load.loadId}`,
          actionName: 'draft_invoice_for_load',
          actionParams: { loadId: load.loadId },
        },
      },
    ];
  },
};
