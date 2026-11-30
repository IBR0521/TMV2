import type { DeliveredLoad } from '../facts/delivered-load';
import type { DriverAlert } from '../facts/driver-alert';
import type { DocumentPhoto } from '../facts/document-photo';
import type { DocumentReceipt } from '../ai/receipts';
import type { LoadDistance } from '../facts/load-distance';
import type { DocumentReading } from '../ai/pipeline';
import type { DriverCandidate } from '../../src/domain/dispatch';
import type { StopDwell } from '../facts/stop-dwell';
import type { Json } from '../../src/server/db/database.types';

/**
 * A rule is a small pure function: event in, actions out (CLAUDE.md, rule 4).
 * It never touches the database, so it can be tested with a plain object.
 */
export type WorkerEvent = {
  id: string;
  companyId: string;
  type: string;
  subjectType: string;
  subjectId: string | null;
  payload: Record<string, unknown>;
  occurredAt: string;
};

/**
 * What a rule wants done.
 *
 * A rule says what should happen; the company's mode for that rule says how.
 * An auto action carries the card it becomes when a carrier has set the rule
 * to "suggest" instead, so one rule function serves both modes and there is
 * only ever one place that decides what the right thing to do is.
 */
export type AutoAction = {
  kind: 'auto';
  /** The handler in worker/actions. */
  actionName: string;
  actionParams: Json;
  /** What goes in audit_log.action. */
  audit: string;
  subjectType?: string;
  subjectId?: string | null;
  /** What is needed to put it back (CLAUDE.md rule 4). */
  undo: Json;
  /** The same thing offered rather than done, for a carrier on "suggest". */
  asCard?: {
    title: string;
    detail?: string;
    dedupeKey: string;
    actionName: string;
    actionParams?: Json;
  };
};

export type SuggestAction = {
  kind: 'suggest';
  /** Suggestion type, usually the event type. */
  type: string;
  title: string;
  detail?: string;
  /** One open card per thing: the same key updates the card in place. */
  dedupeKey: string;
  subjectType?: string;
  subjectId?: string | null;
  /** The service the Accept button runs, with these parameters. */
  actionName?: string;
  actionParams?: Json;
};

/**
 * Telling a driver something.
 *
 * Not an auto action, because an auto action stores what is needed to undo
 * it and a notification that has arrived on a phone cannot be unsent. It
 * writes no audit entry either: nothing about the carrier's records changed.
 *
 * It still answers to the company's mode for its rule, so a carrier who does
 * not want their drivers pinged for something can turn that one off.
 */
export type NotifyAction = {
  kind: 'notify';
  driverId: string;
  title: string;
  body: string;
  /** Where tapping it lands, inside the driver app. */
  href: string;
  /** Replaces an earlier notification with the same tag. */
  tag: string;
};

export type RuleAction = SuggestAction | AutoAction | NotifyAction;

/**
 * Facts a rule cannot look up for itself.
 *
 * A rule is a pure function — event in, actions out — so it cannot read the
 * database, and some decisions need more than the row that changed. Naming
 * what it needs lets the task fetch it and hand it over, which keeps the
 * database access in worker/tasks where it belongs and keeps the rule
 * testable with a plain object.
 */
export type RuleFacts = {
  candidates?: DriverCandidate[];
  pickup?: { lat: number; lng: number } | null;
  dwell?: StopDwell;
  reading?: DocumentReading;
  photo?: DocumentPhoto;
  receipt?: DocumentReceipt;
  distance?: LoadDistance;
  alert?: DriverAlert;
  delivered?: DeliveredLoad;
};

export type Rule = {
  /** Matches a key in src/domain/automation.ts. */
  key: string;
  /** What the task should fetch before calling handle. */
  needs?:
    | 'driver_candidates'
    | 'stop_dwell'
    | 'document_reading'
    | 'document_photo'
    | 'document_receipt'
    | 'load_distance'
    | 'driver_alert_load'
    | 'driver_alert_stop'
    | 'delivered_load';
  handle: (event: WorkerEvent, facts?: RuleFacts) => RuleAction[];
};

/**
 * The cards among a rule's actions.
 *
 * A rule may ask for a card, for something to be done, or both, so reading
 * "the first action" is no longer the same as reading "the card". This narrows
 * it in one place instead of at every call site.
 */
export function cardsIn(actions: readonly RuleAction[]): SuggestAction[] {
  return actions.filter((action): action is SuggestAction => action.kind === 'suggest');
}
