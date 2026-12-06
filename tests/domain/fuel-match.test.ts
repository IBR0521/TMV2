import { describe, expect, it } from 'vitest';
import { defaultModeFor } from '@/domain/automation';
import { fuelImportedRule } from '../../worker/rules/fuel-imported';
import type { AutoAction, WorkerEvent } from '../../worker/rules/types';

/**
 * A fuel-card file that has just landed.
 *
 * Matching is automatic because it is arithmetic on a unit number and a
 * purchase on the wrong truck moves in one click. What is never automatic is
 * guessing which truck "117A" is when two trucks could be.
 */
const event = (imported: number): WorkerEvent => ({
  id: '00000000-0000-0000-0000-0000000000f1',
  companyId: '00000000-0000-0000-0000-0000000000c1',
  type: 'fuel_import.completed',
  subjectType: 'company',
  subjectId: '00000000-0000-0000-0000-0000000000c1',
  payload: { imported },
  occurredAt: '2026-11-30T18:00:00Z',
});

describe('a file of fuel purchases', () => {
  const actions = fuelImportedRule.handle(event(48));
  const auto = actions.find((action): action is AutoAction => action.kind === 'auto');

  it('is matched to trucks and loads without anybody asking', () => {
    expect(defaultModeFor('fuel_import.completed')).toBe('auto');
    expect(auto?.actionName).toBe('match_fuel');
    expect(auto?.audit).toBe('fuel.matched');
  });

  it('knows how to put itself back', () => {
    expect(auto?.undo).toMatchObject({ actionName: 'unmatch_fuel' });
  });

  it('carries the card it becomes for a carrier on "suggest"', () => {
    expect(auto?.asCard?.title).toBe('48 fuel purchases imported');
    expect(auto?.asCard?.detail).toContain('Match them to trucks');
  });

  it('reads as one purchase when there is one', () => {
    const one = fuelImportedRule
      .handle(event(1))
      .find((action): action is AutoAction => action.kind === 'auto');

    expect(one?.asCard?.title).toBe('1 fuel purchase imported');
  });

  it('says nothing about an import that brought nothing in', () => {
    expect(fuelImportedRule.handle(event(0))).toEqual([]);
  });
});
