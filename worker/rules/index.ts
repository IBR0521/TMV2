import { rulesForEvent } from '../../src/domain/automation';
import { complianceExpiringRule } from './compliance-expiring';
import { documentPhotoRule, lumperReceiptRule, podDeliveredRule } from './document-photo';
import { invoiceOverdueRule } from './invoice-overdue';
import { loadDeliveredRule } from './load-delivered';
import { loadDispatchedAlertRule, stopRescheduledAlertRule } from './driver-alerts';
import { documentUploadedRule } from './document-uploaded';
import { loadBookedRule } from './load-booked';
import { maintenanceDueRule } from './maintenance-due';
import { stopDepartedInTransitRule } from './stop-departed-in-transit';
import { stopDepartedRule } from './stop-departed';
import { testPingRule } from './test-ping';
import { fuelImportedRule } from './fuel-imported';
import { loadMilesRule } from './load-miles';
import { quarterClosedRule } from './quarter-closed';
import { receiptReadRule } from './receipt-read';
import { settlementApprovedRule, weekClosedRule } from './week-closed';
import type { Rule } from './types';

/**
 * Every rule, by key. src/domain/automation.ts says which event a key listens
 * for and the mode it runs in by default; this says what it does.
 */
const RULES: readonly Rule[] = [
  testPingRule,
  complianceExpiringRule,
  loadBookedRule,
  stopDepartedRule,
  stopDepartedInTransitRule,
  documentUploadedRule,
  documentPhotoRule,
  podDeliveredRule,
  lumperReceiptRule,
  loadDispatchedAlertRule,
  stopRescheduledAlertRule,
  loadDeliveredRule,
  invoiceOverdueRule,
  weekClosedRule,
  settlementApprovedRule,
  receiptReadRule,
  fuelImportedRule,
  quarterClosedRule,
  loadMilesRule,
  maintenanceDueRule,
];

export function ruleByKey(key: string): Rule | undefined {
  return RULES.find((rule) => rule.key === key);
}

/** The rules listening for an event type, in catalogue order. */
export function rulesListeningFor(eventType: string): Rule[] {
  return rulesForEvent(eventType)
    .map((entry) => ruleByKey(entry.key))
    .filter((rule): rule is Rule => rule !== undefined);
}

export { RULES };
