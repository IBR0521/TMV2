import type { Rule } from './types';

/**
 * A receipt a driver photographed, offered as a cost.
 *
 * docs/spec/spec.md, Event catalog — document.uploaded (receipt): "AI
 * extracts an expense or fuel purchase. Suggest: confirm."
 *
 * Suggest, always. The figures come off a crumpled till roll photographed at
 * a pump, and they end up on a tax return and in somebody's pay. Accepting
 * the card runs the same service the Costs screen runs, with the clicking
 * user's own session (CLAUDE.md rule 4).
 *
 * The card carries the figures rather than hiding them behind a link, because
 * the whole decision is "does this match the photograph" and nobody should
 * have to open two screens to make it.
 */
export const receiptReadRule: Rule = {
  key: 'document.uploaded.receipt',
  needs: 'document_receipt',
  handle: (event, facts) => {
    const receipt = facts?.receipt ?? null;
    if (receipt === null || receipt.draft === null || receipt.checked === null) return [];

    const draft = receipt.draft;
    const checked = receipt.checked;

    // Nothing readable came off it. The photograph is filed and somebody will
    // type it in; a card saying "we could not read this" with no figures on
    // it is a card nobody can do anything with.
    if (!checked.usable) return [];

    const fuel = checked.kind === 'fuel';
    const askAbout =
      checked.uncertain.length === 0
        ? ''
        : ` Check ${checked.uncertain.slice(0, 2).join(' and ')}.`;

    return [
      {
        kind: 'suggest',
        type: event.type,
        title: fuel ? 'Fuel receipt to confirm' : 'Receipt to confirm',
        detail:
          `${receipt.words ?? ''}.${askAbout}`
          + (receipt.standIn
            ? ' Nothing read that receipt: document reading is not switched on.'
            : ''),
        dedupeKey: `receipt.read:${receipt.documentId}`,
        subjectType: 'document',
        subjectId: receipt.documentId,
        // A stand-in invents figures, so there it leads to the screen rather
        // than offering to file them.
        actionName: receipt.standIn ? 'open_costs' : 'file_receipt',
        actionParams: {
          documentId: receipt.documentId,
          loadId: receipt.loadId,
          driverId: receipt.driverId,
          kind: checked.kind,
          category: receipt.category,
          boughtOn: draft.boughtOn,
          vendor: draft.vendor,
          amountCents: draft.amountCents,
          gallons: draft.gallons,
          state: draft.state,
        },
      },
    ];
  },
};
