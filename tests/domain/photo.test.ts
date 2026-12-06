import { describe, expect, it } from 'vitest';
import { judgePhoto, photoKindLabel, type PhotoVerdict } from '@/domain/photo';

/**
 * The line this draws is the one that matters at a gate: only "nobody can read
 * it" sends a driver back to the paperwork. Everything else is kept and
 * reported, because a driver who tapped the wrong button should not have to
 * re-photograph a piece of paper they are already walking away from.
 */
function verdict(over: Partial<PhotoVerdict> = {}): PhotoVerdict {
  return { kind: 'pod', readable: true, signed: true, problems: [], ...over };
}

describe('a photograph nobody can read', () => {
  it('is kept, and another one is asked for', () => {
    const outcome = judgePhoto(
      verdict({ readable: false, problems: ['It is too dark to make out.'] }),
      'pod',
    );

    expect(outcome.keep).toBe(true);
    expect(outcome.retake).toContain('too dark');
    expect(outcome.retake).toContain('Take it again');
    expect(outcome.provesDelivery).toBe(false);
  });

  it('asks in plain words even when the reader gave no reason', () => {
    const outcome = judgePhoto(verdict({ readable: false }), 'bol');

    expect(outcome.retake).toContain('cannot be read');
  });

  // The office is not told: the driver is the one who can fix it, and a card
  // for every blurry photo would bury the cards that need a person.
  it('does not bother the office', () => {
    expect(judgePhoto(verdict({ readable: false }), 'pod').tellTheOffice).toBeNull();
  });
});

describe('a photograph of the wrong thing', () => {
  it('is kept, and the office is told', () => {
    const outcome = judgePhoto(verdict({ kind: 'bol' }), 'pod');

    expect(outcome.keep).toBe(true);
    expect(outcome.retake).toBeNull();
    expect(outcome.tellTheOffice).toContain('Sent as a proof of delivery');
    expect(outcome.tellTheOffice).toContain('bill of lading');
  });

  // The driver was standing in front of the paper and the model was not.
  it('is never acted on by itself', () => {
    expect(judgePhoto(verdict({ kind: 'bol' }), 'pod').provesDelivery).toBe(false);
  });

  it('says nothing when the reader could not tell what it was', () => {
    const outcome = judgePhoto(verdict({ kind: 'something_else', signed: true }), 'receipt');

    expect(outcome.tellTheOffice).toBeNull();
    expect(outcome.keep).toBe(true);
  });
});

describe('a delivery nobody signed', () => {
  it('is kept and reported, and does not prove a delivery', () => {
    const outcome = judgePhoto(verdict({ signed: false }), 'pod');

    expect(outcome.keep).toBe(true);
    expect(outcome.retake).toBeNull();
    expect(outcome.tellTheOffice).toContain('Nobody signed it');
    expect(outcome.provesDelivery).toBe(false);
  });

  it('only matters for a POD', () => {
    expect(judgePhoto(verdict({ kind: 'bol', signed: false }), 'bol').tellTheOffice).toBeNull();
  });
});

describe('a good POD', () => {
  it('proves the delivery and bothers nobody', () => {
    const outcome = judgePhoto(verdict(), 'pod');

    expect(outcome).toEqual({
      keep: true,
      retake: null,
      tellTheOffice: null,
      provesDelivery: true,
    });
  });

  it('is the only thing that proves one', () => {
    expect(judgePhoto(verdict({ signed: null }), 'pod').provesDelivery).toBe(false);
    expect(judgePhoto(verdict({ kind: 'receipt' }), 'receipt').provesDelivery).toBe(false);
  });
});

describe('the words', () => {
  it('are what a carrier calls these things', () => {
    expect(photoKindLabel('pod')).toBe('Proof of delivery');
    expect(photoKindLabel('bol')).toBe('Bill of lading');
    expect(photoKindLabel('lumper')).toBe('Lumper receipt');
  });
});
