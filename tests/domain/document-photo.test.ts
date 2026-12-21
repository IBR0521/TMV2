import { describe, expect, it } from 'vitest';
import { defaultModeFor, rulesForEvent } from '@/domain/automation';
import { judgePhoto, type PhotoVerdict } from '@/domain/photo';
import {
  documentPhotoRule,
  lumperReceiptRule,
  podDeliveredRule,
} from '../../worker/rules/document-photo';
import { cardsIn, type AutoAction, type RuleFacts, type WorkerEvent } from '../../worker/rules/types';

/**
 * The two rules that act on a photograph a driver sent. Between them they can
 * send somebody back across a yard and mark a load delivered, so most of what
 * is tested here is when they stay quiet.
 */
const event: WorkerEvent = {
  id: '00000000-0000-0000-0000-0000000000ef',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'document.uploaded',
  subjectType: 'document',
  subjectId: '00000000-0000-0000-0000-0000000000d1',
  payload: {},
  occurredAt: '2026-11-29T18:00:00Z',
};

function facts(
  over: { verdict?: Partial<PhotoVerdict>; photo?: Record<string, unknown> } = {},
): RuleFacts {
  const verdict: PhotoVerdict = {
    kind: 'pod',
    readable: true,
    signed: true,
    problems: [],
    ...over.verdict,
  };

  return {
    photo: {
      look: {
        documentId: event.subjectId!,
        loadId: '00000000-0000-0000-0000-0000000000l1',
        stopId: '00000000-0000-0000-0000-0000000000s2',
        kind: 'pod',
        verdict,
        outcome: judgePhoto(verdict, 'pod'),
        because: null,
        standIn: false,
      },
      isLastStop: true,
      loadStatus: 'in_transit',
      loadNumber: '1041',
      driverName: 'Dee Baker',
      driverId: '00000000-0000-0000-0000-0000000000dr',
      facilityName: 'Kroger DC 42',
      ...over.photo,
    },
  };
}

const autos = (given: RuleFacts): AutoAction[] =>
  podDeliveredRule.handle(event, given).filter((a): a is AutoAction => a.kind === 'auto');

describe('a photograph nobody can read', () => {
  const unreadable = facts({ verdict: { readable: false, problems: ['It is too blurred.'] } });

  it('puts it on Today, naming the driver and the load', () => {
    const [card] = cardsIn(documentPhotoRule.handle(event, unreadable));

    expect(card?.title).toContain('Dee Baker');
    expect(card?.title).toContain('#1041');
    expect(card?.detail).toContain('too blurred');
  });

  // A dispatcher cannot see that a driver is being asked for another photo,
  // and a load waiting on paperwork is theirs to chase.
  it('is one card per document, not per attempt', () => {
    const [card] = cardsIn(documentPhotoRule.handle(event, unreadable));
    expect(card?.dedupeKey).toBe(`document.retake:${event.subjectId}`);
  });

  // Phase 4c. The driver is the only person who can fix it, and only while
  // they are still near the paper — which is the point of notifications.
  it('reaches the driver’s phone as well as Today', () => {
    const [notice] = documentPhotoRule
      .handle(event, unreadable)
      .filter((action) => action.kind === 'notify');

    expect(notice).toBeDefined();
    if (notice?.kind !== 'notify') throw new Error('not a notification');

    expect(notice.driverId).toBe('00000000-0000-0000-0000-0000000000dr');
    expect(notice.title).toBe('Take that photo again');
    expect(notice.body).toContain('too blurred');
    expect(notice.href).toBe('/d/capture');
  });

  it('tells nobody on the phone when the load has no driver', () => {
    const orphan = facts({ verdict: { readable: false, problems: ['It is too blurred.'] } });
    orphan.photo!.driverId = null;

    expect(documentPhotoRule.handle(event, orphan).every((a) => a.kind === 'suggest')).toBe(true);
  });

  it('never delivers the load', () => {
    expect(autos(unreadable)).toEqual([]);
  });
});

describe('a photograph of the wrong thing', () => {
  it('asks the office to check it', () => {
    const [card] = cardsIn(documentPhotoRule.handle(event, facts({ verdict: { kind: 'bol' } })));

    expect(card?.title).toContain('Check the paperwork on #1041');
    expect(card?.detail).toContain('bill of lading');
  });
});

describe('a good photograph', () => {
  it('says nothing to anybody', () => {
    expect(documentPhotoRule.handle(event, facts())).toEqual([]);
  });
});

describe('a signed POD on the last stop', () => {
  it('delivers the load by itself', () => {
    const [action] = autos(facts());

    expect(action?.actionName).toBe('move_load');
    expect(action?.actionParams).toEqual({
      loadId: '00000000-0000-0000-0000-0000000000l1',
      to: 'delivered',
    });
    expect(action?.audit).toBe('load.delivered');
    expect(action?.undo).toEqual({
      actionName: 'move_load',
      loadId: '00000000-0000-0000-0000-0000000000l1',
      to: 'in_transit',
    });
  });

  // Delivering a load is what lets an invoice go out, so every one of these
  // has to line up before it happens by itself.
  it('does not deliver one that is not on the last stop', () => {
    expect(autos(facts({ photo: { isLastStop: false } }))).toEqual([]);
  });

  it('does not deliver one that is not out on the road', () => {
    expect(autos(facts({ photo: { loadStatus: 'dispatched' } }))).toEqual([]);
    expect(autos(facts({ photo: { loadStatus: 'delivered' } }))).toEqual([]);
  });

  it('does not deliver on an unsigned POD', () => {
    expect(autos(facts({ verdict: { signed: false } }))).toEqual([]);
  });

  it('does not deliver on a photograph of something else', () => {
    expect(autos(facts({ verdict: { kind: 'bol' } }))).toEqual([]);
  });

  /**
   * The one that matters most on a laptop: with no API key the reader invents
   * "readable, signed", and a load delivered on an invented verdict is the
   * worst thing this phase could do.
   */
  it('offers a card instead of acting when nothing actually read it', () => {
    const standIn = facts();
    standIn.photo!.look.standIn = true;

    expect(autos(standIn)).toEqual([]);

    const [card] = cardsIn(podDeliveredRule.handle(event, standIn));
    expect(card?.title).toContain('#1041');
    expect(card?.detail).toContain('document reading is not switched on');
    expect(card?.actionName).toBe('move_load_delivered');
  });
});

describe('the catalogue', () => {
  it('lists both rules against the event, with sensible defaults', () => {
    const keys = rulesForEvent('document.uploaded').map((rule) => rule.key);

    expect(keys).toContain('document.uploaded.check');
    expect(keys).toContain('document.uploaded.delivered');
    expect(keys).toContain('document.uploaded.review');

    expect(defaultModeFor('document.uploaded.delivered')).toBe('auto');
    expect(defaultModeFor('document.uploaded.check')).toBe('suggest');
  });
});

describe('a lumper receipt the driver paid', () => {
  const receipt = (over: Record<string, unknown> = {}): RuleFacts => {
    const verdict: PhotoVerdict = {
      kind: 'lumper',
      readable: true,
      signed: null,
      problems: [],
      ...((over.verdict as Partial<PhotoVerdict>) ?? {}),
    };

    return facts({
      verdict,
      photo: {
        look: {
          documentId: event.subjectId!,
          loadId: '00000000-0000-0000-0000-0000000000l1',
          stopId: '00000000-0000-0000-0000-0000000000s1',
          kind: 'lumper',
          verdict,
          outcome: judgePhoto(verdict, 'lumper'),
          because: null,
          standIn: false,
        },
        ...over,
      },
    });
  };

  it('offers it as a charge on the load, naming the dock', () => {
    const [card] = cardsIn(lumperReceiptRule.handle(event, receipt()));

    expect(card).toMatchObject({
      actionName: 'add_lumper_charge',
      subjectType: 'load',
      subjectId: '00000000-0000-0000-0000-0000000000l1',
    });
    expect(card?.title).toBe('Bill the lumper Dee Baker paid on #1041');
    expect(card?.detail).toContain('Kroger DC 42');
  });

  it('never names an amount: that comes off the receipt', () => {
    const [card] = cardsIn(lumperReceiptRule.handle(event, receipt()));

    expect(card?.detail).toContain('type the amount from the receipt');
    // Nothing numeric is carried: the charge is made with no figure on it and
    // the office reads the receipt.
    expect(card?.actionParams).toEqual({
      loadId: '00000000-0000-0000-0000-0000000000l1',
      documentId: event.subjectId,
      where: 'Kroger DC 42',
      who: 'Dee Baker',
    });
  });

  it('is a card and never automatic, because a charge with no figure on it is not an invoice', () => {
    const actions = lumperReceiptRule.handle(event, receipt());

    expect(actions.every((action) => action.kind === 'suggest')).toBe(true);
  });

  it('stays quiet on a receipt nobody can read, which is already going back', () => {
    const blurred: PhotoVerdict = {
      kind: 'lumper',
      readable: false,
      signed: null,
      problems: ['It is too dark.'],
    };

    expect(lumperReceiptRule.handle(event, receipt({ verdict: blurred }))).toEqual([]);
  });

  it('stays quiet on every other kind of paperwork', () => {
    expect(lumperReceiptRule.handle(event, facts())).toEqual([]);
  });

  it('says so without a dock on the stop', () => {
    const [card] = cardsIn(lumperReceiptRule.handle(event, receipt({ facilityName: null })));

    expect(card?.detail).toContain('A lumper receipt came in.');
  });
});
