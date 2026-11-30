/**
 * What a cost can be for.
 *
 * Pure data, in the domain rather than in the costs service, because the
 * receipt reader checks a model's answer against this list and the domain
 * cannot reach into src/server.
 *
 * Short and closed on purpose: a carrier who can file a cost under eleven
 * headings files it under the same heading twice running, and a list of forty
 * is a list nobody uses the bottom of. "Other" with a note is better than a
 * heading somebody guesses at.
 */
export const EXPENSE_CATEGORIES = [
  'fuel',
  'tolls',
  'scales',
  'repair',
  'tires',
  'permits',
  'insurance',
  'lumper',
  'parking',
  'supplies',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  fuel: 'Fuel',
  tolls: 'Tolls',
  scales: 'Scales',
  repair: 'Repair',
  tires: 'Tires',
  permits: 'Permits',
  insurance: 'Insurance',
  lumper: 'Lumper',
  parking: 'Parking',
  supplies: 'Supplies',
  other: 'Other',
};

export function expenseCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category as ExpenseCategory] ?? category;
}
