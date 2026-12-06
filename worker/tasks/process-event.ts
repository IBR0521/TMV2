import type { Task } from 'graphile-worker';
import { defaultModeFor, isAutomationMode, type AutomationMode } from '../../src/domain/automation';
import { serviceDb } from '../db';
import { deliveredLoadFor } from '../facts/delivered-load';
import { alertForLoad, alertForStop } from '../facts/driver-alert';
import { documentPhotoFor } from '../facts/document-photo';
import { documentReceiptFor } from '../facts/document-receipt';
import { loadDistanceFor } from '../facts/load-distance';
import { documentReadingFor } from '../facts/document-reading';
import { driverCandidatesFor } from '../facts/driver-candidates';
import { stopDwellFor } from '../facts/stop-dwell';
import { rulesListeningFor } from '../rules';
import { AUTO_HANDLERS } from '../actions';
import { notifyDriver } from '../push';
import type {
  AutoAction,
  NotifyAction,
  Rule,
  RuleFacts,
  SuggestAction,
  WorkerEvent,
} from '../rules/types';

/**
 * One event, every rule that listens for it.
 *
 * docs/spec/architecture.md, Automation engine, steps 3 and 4: load the rules
 * for the event type, check the company's mode for each, and apply what the
 * rule returns. The job is safe to run twice: an event already marked
 * processed is skipped, and a suggestion is upserted on its dedupe key.
 */
type Payload = { event_id?: unknown; company_id?: unknown };

async function modeFor(companyId: string, ruleKey: string): Promise<AutomationMode> {
  const { data, error } = await serviceDb()
    .from('automation_settings')
    .select('mode')
    .eq('company_id', companyId)
    .eq('rule_key', ruleKey)
    .maybeSingle();

  if (error) throw new Error(`automation_settings: ${error.message}`);
  if (!data || !isAutomationMode(data.mode)) return defaultModeFor(ruleKey);
  return data.mode;
}

async function applySuggestion(event: WorkerEvent, action: SuggestAction): Promise<void> {
  const { error } = await serviceDb()
    .from('suggestions')
    .upsert(
      {
        company_id: event.companyId,
        type: action.type,
        title: action.title,
        detail: action.detail ?? null,
        subject_type: action.subjectType ?? event.subjectType,
        subject_id: action.subjectId ?? event.subjectId,
        action_name: action.actionName ?? null,
        action_params: action.actionParams ?? {},
        dedupe_key: action.dedupeKey,
        event_id: event.id,
        // A repeated event re-opens the card rather than stacking another one.
        status: 'open',
        resolved_at: null,
        resolved_by: null,
      },
      { onConflict: 'company_id,dedupe_key' },
    );

  if (error) throw new Error(`suggestions upsert: ${error.message}`);
}

/** The same thing offered rather than done, for a carrier on "suggest". */
function cardFrom(event: WorkerEvent, action: AutoAction): SuggestAction {
  const card = action.asCard!;
  return {
    kind: 'suggest',
    type: event.type,
    title: card.title,
    detail: card.detail,
    dedupeKey: card.dedupeKey,
    subjectType: action.subjectType,
    subjectId: action.subjectId,
    actionName: card.actionName,
    actionParams: card.actionParams ?? action.actionParams,
  };
}

/**
 * Doing it, and writing down that we did.
 *
 * CLAUDE.md rule 4: an auto action writes audit_log with actor "automation"
 * and stores what is needed to undo it. Nothing is written when nothing
 * happened — a handler that refuses because the office got there first has
 * changed no records, and an audit entry saying otherwise would be a lie in
 * the one place that is supposed to be reliable.
 */
async function applyAuto(event: WorkerEvent, action: AutoAction): Promise<void> {
  const handler = AUTO_HANDLERS[action.actionName];
  if (handler === undefined) {
    throw new Error(`no auto handler named ${action.actionName}`);
  }

  const outcome = await handler(
    event.companyId,
    (action.actionParams ?? {}) as Record<string, unknown>,
  );

  if (!outcome.done) return;

  const { error } = await serviceDb()
    .from('audit_log')
    .insert({
      company_id: event.companyId,
      actor_type: 'automation',
      actor_id: null,
      action: action.audit,
      subject_type: action.subjectType ?? event.subjectType,
      subject_id: action.subjectId ?? event.subjectId,
      before: { event: event.type },
      after: outcome.detail ?? null,
      undo: action.undo,
    });

  if (error) throw new Error(`audit_log: ${error.message}`);
}

/**
 * Telling the driver. A failure is logged and not raised: a phone that could
 * not be reached must not fail the job and make every other rule for this
 * event run again.
 */
async function applyNotify(event: WorkerEvent, action: NotifyAction): Promise<void> {
  const sent = await notifyDriver(event.companyId, action.driverId, {
    title: action.title,
    body: action.body,
    href: action.href,
    tag: action.tag,
  });

  if (sent.gone > 0) {
    console.log(`worker: ${sent.gone} device(s) retired while sending "${action.tag}"`);
  }
}

/**
 * What a rule asked for. The rule stays a pure function; the fetching is here,
 * where the database belongs.
 */
async function factsFor(rule: Rule, event: WorkerEvent): Promise<RuleFacts> {
  if (rule.needs === undefined || event.subjectId === null) return {};

  if (rule.needs === 'driver_candidates') {
    return driverCandidatesFor(event.companyId, event.subjectId);
  }

  if (rule.needs === 'document_reading') {
    return documentReadingFor(event.companyId, event.subjectId);
  }

  if (rule.needs === 'document_photo') {
    return documentPhotoFor(event.companyId, event.subjectId);
  }

  if (rule.needs === 'document_receipt') {
    return documentReceiptFor(event.companyId, event.subjectId);
  }

  if (rule.needs === 'load_distance') {
    return loadDistanceFor(event.companyId, event.subjectId);
  }

  if (rule.needs === 'driver_alert_load') {
    return alertForLoad(event.companyId, event.subjectId);
  }

  if (rule.needs === 'driver_alert_stop') {
    return alertForStop(event.companyId, event.subjectId);
  }

  if (rule.needs === 'delivered_load') {
    return deliveredLoadFor(event.companyId, event.subjectId);
  }

  return { dwell: await stopDwellFor(event.companyId, event.subjectId) };
}

/**
 * The same facts, fetched once per event.
 *
 * Two rules listen for a photograph — one asks for another, the other
 * delivers the load — and looking at it costs a model call. Asking the same
 * question twice would double every carrier's bill for no answer they did not
 * already have.
 */
function factsOnce(event: WorkerEvent): (rule: Rule) => Promise<RuleFacts> {
  const asked = new Map<string, Promise<RuleFacts>>();

  return (rule) => {
    if (rule.needs === undefined) return Promise.resolve({});

    const held = asked.get(rule.needs);
    if (held !== undefined) return held;

    const fetching = factsFor(rule, event);
    asked.set(rule.needs, fetching);
    return fetching;
  };
}

export const processEvent: Task = async (rawPayload, helpers) => {
  const payload = (rawPayload ?? {}) as Payload;
  const eventId = typeof payload.event_id === 'string' ? payload.event_id : null;
  if (!eventId) {
    helpers.logger.warn('process_event called without an event_id');
    return;
  }

  const db = serviceDb();
  const { data: row, error } = await db
    .from('events')
    .select('id, company_id, type, subject_type, subject_id, payload, occurred_at, processed_at')
    .eq('id', eventId)
    .maybeSingle();

  if (error) throw new Error(`events: ${error.message}`);
  if (!row) {
    helpers.logger.warn(`event ${eventId} is gone`);
    return;
  }
  if (row.processed_at) return;

  const event: WorkerEvent = {
    id: row.id,
    companyId: row.company_id,
    type: row.type,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    occurredAt: row.occurred_at,
  };

  const facts = factsOnce(event);

  for (const rule of rulesListeningFor(event.type)) {
    const mode = await modeFor(event.companyId, rule.key);
    if (mode === 'off') continue;

    for (const action of rule.handle(event, await facts(rule))) {
      // A rule with nothing automatic to offer — detention, where the figure
      // depends on a contract TruckMates does not hold — can only ever be a
      // card, so a carrier who set that rule to "auto" still gets the card
      // rather than silence.
      if (action.kind === 'suggest') {
        await applySuggestion(event, action);
        continue;
      }

      // A notification is sent in any mode but "off", which was checked
      // above: there is no half-measure between telling somebody and not.
      if (action.kind === 'notify') {
        await applyNotify(event, action);
        continue;
      }

      if (mode === 'auto') {
        await applyAuto(event, action);
      } else if (action.asCard !== undefined) {
        await applySuggestion(event, cardFrom(event, action));
      }
    }
  }

  const { error: doneError } = await db
    .from('events')
    .update({ processed_at: new Date().toISOString() })
    .eq('id', event.id)
    .eq('company_id', event.companyId);

  if (doneError) throw new Error(`events update: ${doneError.message}`);
};
