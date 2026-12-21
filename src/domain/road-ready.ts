import { complianceKindLabel, type ComplianceKind, type ExpiryState } from './fleet';
import type { DueState } from './maintenance';

/**
 * Whether a driver, truck or trailer can be sent out, and if not, why.
 *
 * Found in review (22 December 2026): the dispatch suggestion offered unit 131
 * for a load while its DOT annual inspection was 6 days overdue, and the fleet
 * list called its paperwork "In order", because that column only read the
 * documents. The owner's decision: never suggest one that is held, and warn
 * (in words, not a block) when somebody assigns it by hand, since the work may
 * have been done and not recorded yet.
 *
 * Held means an expired document (CDL, medical card, registration, insurance,
 * annual inspection) or a service schedule that is overdue. "Due" and "soon"
 * do not hold anything: those are for planning, not for stopping a truck.
 */
export type PaperworkFact = {
  kind: ComplianceKind;
  state: ExpiryState;
  daysLeft: number;
  /** "Expired 3 days ago", as the chip says it (src/domain/fleet.ts). */
  label: string;
};

export type ServiceFact = {
  task: string;
  state: DueState;
  /** "Overdue by 6 days", as the chip says it (src/domain/maintenance.ts). */
  label: string;
};

/** Why this one should not go out, in a dispatcher's words, or null. */
export function holdOf(
  paperwork: readonly PaperworkFact[],
  services: readonly ServiceFact[] = [],
): string | null {
  const expired = paperwork
    .filter((document) => document.state === 'expired')
    .sort((a, b) => a.daysLeft - b.daysLeft)[0];
  if (expired !== undefined) {
    return `${complianceKindLabel(expired.kind)} ${lowerFirst(expired.label)}`;
  }

  const overdue = services.find((service) => service.state === 'overdue');
  if (overdue !== undefined) return `${overdue.task} ${lowerFirst(overdue.label)}`;

  return null;
}

function lowerFirst(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1);
}
