import { describe, expect, it } from 'vitest';
import { daysBetween, journeyInShort, loadJourney, type JourneyFacts } from '../../src/domain/journey';
import { shortDay } from '../../src/domain/time';

const base: JourneyFacts = {
  status: 'booked',
  bookedOn: '2026-12-01',
  dispatchedOn: null,
  pickedUpOn: null,
  deliveredOn: null,
  invoice: null,
  settlement: null,
  today: '2026-12-02',
};

const states = (facts: JourneyFacts) => loadJourney(facts).steps.map((step) => step.state);

describe('loadJourney', () => {
  it('marks what happened, the one step waiting, and the rest to do', () => {
    expect(states(base)).toEqual(['done', 'next', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(loadJourney(base).steps[0]).toMatchObject({ label: 'Booked', on: '2026-12-01' });
  });

  it('has nothing done on a draft', () => {
    expect(states({ ...base, status: 'draft', bookedOn: null })[0]).toBe('next');
    expect(journeyInShort(loadJourney({ ...base, status: 'draft' }))).toEqual({ text: 'Draft', warning: false });
  });

  it('waits on the invoice once delivered, and is late from the next day', () => {
    const delivered = { ...base, status: 'delivered' as const, deliveredOn: '2026-12-02' };
    const sameDay = loadJourney(delivered).steps[4]!;
    expect(sameDay).toMatchObject({ state: 'next', note: 'Not invoiced' });

    const later = loadJourney({ ...delivered, today: '2026-12-05' });
    expect(later.steps[4]).toMatchObject({ state: 'late', note: 'Not invoiced · 3 days' });
    expect(journeyInShort(later)).toEqual({ text: 'Not invoiced · 3 days', warning: true });
  });

  it('counts a draft invoice as not invoiced yet', () => {
    const facts: JourneyFacts = {
      ...base,
      status: 'delivered',
      deliveredOn: '2026-12-01',
      invoice: { stage: 'draft', issuedOn: '2026-12-01', sentOn: null, dueOn: '2026-12-31', paidOn: null },
    };
    expect(loadJourney(facts).steps[4]).toMatchObject({ state: 'late', note: 'Draft, not sent · 1 day' });
  });

  it('waits on payment once sent, and is late past the due date', () => {
    const sent: JourneyFacts = {
      ...base,
      status: 'delivered',
      deliveredOn: '2026-12-01',
      invoice: { stage: 'sent', issuedOn: '2026-12-01', sentOn: '2026-12-02', dueOn: '2026-12-31', paidOn: null },
      today: '2026-12-10',
    };
    expect(loadJourney(sent).steps[4]).toMatchObject({ state: 'done', on: '2026-12-02' });
    expect(loadJourney(sent).steps[5]!.state).toBe('next');
    expect(journeyInShort(loadJourney(sent))).toEqual({ text: 'Invoiced', warning: false });

    const overdue = loadJourney({ ...sent, today: '2027-01-02' });
    expect(overdue.steps[5]).toMatchObject({ state: 'late', note: 'Overdue 2 days' });
  });

  it('ends when the driver has been paid for it', () => {
    const facts: JourneyFacts = {
      ...base,
      status: 'delivered',
      dispatchedOn: '2026-12-01',
      pickedUpOn: '2026-12-01',
      deliveredOn: '2026-12-02',
      invoice: { stage: 'paid', issuedOn: '2026-12-02', sentOn: '2026-12-02', dueOn: '2026-12-30', paidOn: '2026-12-20' },
      settlement: { stage: 'approved', approvedOn: '2026-12-08', paidOn: null },
    };
    expect(journeyInShort(loadJourney(facts))).toEqual({ text: 'Paid · Settlement approved', warning: false });

    const settled = loadJourney({ ...facts, settlement: { stage: 'paid', approvedOn: '2026-12-08', paidOn: '2026-12-09' } });
    expect(settled.steps.every((step) => step.state === 'done')).toBe(true);
    expect(journeyInShort(settled)).toEqual({ text: 'Driver paid', warning: false });
  });

  it('leaves a cancelled load where it stopped, with nothing waiting', () => {
    const journey = loadJourney({ ...base, status: 'cancelled' });
    expect(journey.cancelled).toBe(true);
    expect(journey.steps.some((step) => step.state === 'next' || step.state === 'late')).toBe(false);
    expect(journeyInShort(journey).text).toBe('Cancelled');
  });

  it('does not leave earlier steps waiting when paperwork ran ahead', () => {
    const facts: JourneyFacts = {
      ...base,
      status: 'in_transit',
      invoice: { stage: 'sent', issuedOn: '2026-12-01', sentOn: '2026-12-01', dueOn: '2026-12-31', paidOn: null },
    };
    expect(states(facts).slice(0, 5)).toEqual(['done', 'done', 'done', 'done', 'done']);
  });
});

describe('days', () => {
  it('counts whole days across a month end', () => {
    expect(daysBetween('2026-11-30', '2026-12-02')).toBe(2);
  });

  it('writes a short day', () => {
    expect(shortDay('2026-12-03')).toBe('Dec 3');
    expect(shortDay('nonsense')).toBe('nonsense');
  });
});
