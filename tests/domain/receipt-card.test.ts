import { describe, expect, it } from 'vitest';
import { defaultModeFor } from '@/domain/automation';
import { checkReceipt, categoryFor, receiptWords, type ReceiptDraft } from '@/domain/receipt';
import { receiptReadRule } from '../../worker/rules/receipt-read';
import { cardsIn, type RuleFacts, type WorkerEvent } from '../../worker/rules/types';

/**
 * The card a photographed receipt becomes.
 *
 * It carries the figures rather than hiding them behind a link: the whole
 * decision is "does this match the photograph", and nobody should have to
 * open two screens to make it.
 */
const event: WorkerEvent = {
  id: '00000000-0000-0000-0000-0000000000e1',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'document.uploaded',
  subjectType: 'document',
  subjectId: '00000000-0000-0000-0000-0000000000d7',
  payload: {},
  occurredAt: '2026-11-30T18:00:00Z',
};

const TODAY = '2026-11-30';

function facts(over: Partial<ReceiptDraft> = {}, standIn = false): RuleFacts {
  const draft: ReceiptDraft = {
    boughtOn: '2026-11-28',
    vendor: "Love's Travel Stop",
    amountCents: 42_900,
    gallons: 118.432,
    state: 'TN',
    category: 'fuel',
    problems: [],
    ...over,
  };

  const checked = checkReceipt(draft, TODAY);

  return {
    receipt: {
      documentId: event.subjectId!,
      loadId: '00000000-0000-0000-0000-0000000000l1',
      driverId: '00000000-0000-0000-0000-0000000000dr',
      draft,
      checked,
      words: receiptWords(draft, checked),
      category: categoryFor(draft),
      because: null,
      standIn,
    },
  };
}

describe('a fuel receipt', () => {
  const [card] = cardsIn(receiptReadRule.handle(event, facts()));

  it('offers the figures, so the check is against the photo', () => {
    expect(card?.title).toBe('Fuel receipt to confirm');
    expect(card?.detail).toBe("118.432 gallons, TN, $429.00 at Love's Travel Stop.");
    expect(card?.actionName).toBe('file_receipt');
  });

  it('carries everything the cost needs, and the gallons IFTA needs', () => {
    expect(card?.actionParams).toMatchObject({
      kind: 'fuel',
      amountCents: 42_900,
      gallons: 118.432,
      state: 'TN',
      boughtOn: '2026-11-28',
    });
  });

  it('is a suggestion, never automatic: these figures reach a tax return', () => {
    expect(defaultModeFor('document.uploaded.receipt')).toBe('suggest');
    expect(receiptReadRule.handle(event, facts()).every((a) => a.kind === 'suggest')).toBe(true);
  });
});

describe('a receipt with something to look at', () => {
  it('says what to check, in the card', () => {
    const [card] = cardsIn(receiptReadRule.handle(event, facts({ state: null })));

    expect(card?.detail).toContain('Check which state');
  });
});

describe('a receipt nothing could be read off', () => {
  it('raises no card at all: there is nothing to confirm', () => {
    expect(receiptReadRule.handle(event, facts({ amountCents: null }))).toEqual([]);
  });
});

describe('a receipt a stand-in invented', () => {
  const [card] = cardsIn(receiptReadRule.handle(event, facts({}, true)));

  it('says so, and leads to the screen rather than offering to file it', () => {
    expect(card?.detail).toContain('document reading is not switched on');
    expect(card?.actionName).toBe('open_costs');
  });
});

describe('a toll receipt', () => {
  const toll = facts({ category: 'tolls', gallons: null, state: null, amountCents: 1_480 });
  const [card] = cardsIn(receiptReadRule.handle(event, toll));

  it('is an ordinary cost, with its category on it', () => {
    expect(card?.title).toBe('Receipt to confirm');
    expect(card?.actionParams).toMatchObject({ kind: 'expense', category: 'tolls' });
  });
});
