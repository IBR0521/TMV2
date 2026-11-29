import { describe, expect, it } from 'vitest';
import { suggestionLink } from '@/domain/automation';
import { weekClosedRule } from '../../worker/rules/week-closed';
import { cardsIn, type WorkerEvent } from '../../worker/rules/types';

/**
 * The Monday card (docs/spec/flows.md, flow 4, step 2).
 */
const event = (payload: Record<string, unknown>): WorkerEvent => ({
  id: '00000000-0000-0000-0000-0000000000ee',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'week.closed',
  subjectType: 'company',
  subjectId: '00000000-0000-0000-0000-0000000000c1',
  payload,
  occurredAt: '2026-11-30T06:00:00Z',
});

const week = {
  periodStart: '2026-11-23',
  periodEnd: '2026-11-29',
  periodLabel: 'Nov 23 – Nov 29',
  settlements: 8,
  totalNetCents: 1_423_000,
  needALook: 2,
  dedupeKey: 'week.closed:c1:2026-11-23',
};

describe('the week closing', () => {
  it('says how many, how much, and how many need a look', () => {
    const [card] = cardsIn(weekClosedRule.handle(event(week)));

    expect(card?.title).toBe('8 settlements are ready for Nov 23 – Nov 29');
    expect(card?.detail).toBe('$14,230.00 in all. 2 need a look. Nothing is paid until you approve it.');
  });

  it('says so plainly when nothing needs a look', () => {
    const [card] = cardsIn(weekClosedRule.handle(event({ ...week, needALook: 0 })));

    expect(card?.detail).toContain('Nothing needs a look.');
  });

  it('reads as one settlement when there is one', () => {
    const [card] = cardsIn(weekClosedRule.handle(event({ ...week, settlements: 1, needALook: 1 })));

    expect(card?.title).toBe('1 settlement is ready for Nov 23 – Nov 29');
    expect(card?.detail).toContain('1 needs a look.');
  });

  it('says nothing at all when no settlement was built', () => {
    expect(weekClosedRule.handle(event({ ...week, settlements: 0 }))).toEqual([]);
  });

  it('is followed to the screen, never accepted: approving pay is not one click on Today', () => {
    const [card] = cardsIn(weekClosedRule.handle(event(week)));

    expect(card?.actionName).toBe('open_settlements');
    expect(suggestionLink('open_settlements', { periodStart: '2026-11-23' })).toEqual({
      href: '/pay?period=2026-11-23',
      label: 'Open them',
    });
  });

  it('still leads somewhere when the period went missing', () => {
    expect(suggestionLink('open_settlements', {})).toEqual({ href: '/pay', label: 'Open them' });
  });
});
