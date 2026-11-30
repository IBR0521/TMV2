import type { Rule } from './types';

/**
 * A fuel-card file that has just been imported.
 *
 * docs/spec/spec.md, Event catalog — fuel_import.completed: "Purchases
 * matched to trucks and loads. Auto, suggest: fix unmatched."
 *
 * Matching is automatic because it is arithmetic on a unit number and costs
 * nobody anything if it is wrong — a purchase on the wrong truck is moved in
 * one click, and the undo puts every row in this run back where it was.
 * What is not automatic is guessing: a row whose unit nobody recognises stays
 * unmatched, and the Fuel screen puts those first.
 */
export const fuelImportedRule: Rule = {
  key: 'fuel_import.completed',
  handle: (event) => {
    const imported =
      typeof event.payload.imported === 'number' ? event.payload.imported : 0;

    if (imported === 0) return [];

    return [
      {
        kind: 'auto',
        actionName: 'match_fuel',
        actionParams: { imported },
        audit: 'fuel.matched',
        subjectType: 'company',
        subjectId: event.companyId,
        // Everything this run matched, back to unmatched.
        undo: { actionName: 'unmatch_fuel', since: event.occurredAt },
        asCard: {
          title: `${imported} fuel ${imported === 1 ? 'purchase' : 'purchases'} imported`,
          detail: 'Match them to trucks and the loads they were running.',
          dedupeKey: `fuel.import:${event.id}`,
          actionName: 'match_fuel_now',
          actionParams: {},
        },
      },
    ];
  },
};
