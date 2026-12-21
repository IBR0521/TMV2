/**
 * The rule catalogue: which event a rule listens for, and the mode it runs in
 * when a company has not chosen one.
 *
 * The rule functions themselves live in worker/rules (CLAUDE.md, rule 4); this
 * is the shared data both the worker and the Settings screen read, which is
 * why it sits in src/domain where both may import it.
 *
 * Pure: no database, no network, no clock.
 */
export const AUTOMATION_MODES = ['auto', 'suggest', 'off'] as const;

export type AutomationMode = (typeof AUTOMATION_MODES)[number];

export type AutomationRule = {
  key: string;
  /** The event type from docs/spec/spec.md, Event catalog. */
  event: string;
  label: string;
  /** What the card or action says once the rule fires. */
  description: string;
  defaultMode: AutomationMode;
};

/**
 * Phase 1's rule exists to prove the pipe end to end: trigger -> events row ->
 * worker job -> suggestion -> Today, live. Phase 2 adds the first rule a
 * carrier actually cares about. Phase 3 adds the load rules.
 */
export const AUTOMATION_RULES: readonly AutomationRule[] = [
  {
    key: 'test.ping.acknowledge',
    event: 'test.ping',
    label: 'Test event',
    description: 'Puts a card on Today so the automation pipe can be checked.',
    defaultMode: 'suggest',
  },
  {
    key: 'load.booked.assign',
    event: 'load.booked',
    label: 'Needs a driver',
    description:
      'When a load is booked, ranks the drivers who are free and suggests the '
      + 'one closest to the pickup.',
    defaultMode: 'suggest',
  },
  {
    key: 'stop.departed.detention',
    event: 'stop.departed',
    label: 'Detention',
    description:
      'When a truck sat at a dock longer than the dock allows, offers to put a '
      + 'detention line on the load.',
    defaultMode: 'suggest',
  },
  {
    key: 'stop.departed.in_transit',
    event: 'stop.departed',
    label: 'In transit',
    description:
      'When the truck leaves the first pickup, marks the load in transit. '
      + 'Set it to suggest if you would rather move loads along yourself.',
    defaultMode: 'auto',
  },
  {
    key: 'document.uploaded.review',
    event: 'document.uploaded',
    label: 'Rate cons',
    description:
      'When a rate confirmation is uploaded, reads it and offers the load it '
      + 'describes for checking. Nothing is saved until somebody confirms it.',
    defaultMode: 'suggest',
  },
  {
    key: 'document.uploaded.check',
    event: 'document.uploaded',
    label: 'Driver paperwork',
    description:
      'Looks at every photograph a driver sends. A photo nobody can read is '
      + 'sent back to them, and anything odd about it is put on Today.',
    defaultMode: 'suggest',
  },
  {
    key: 'document.uploaded.delivered',
    event: 'document.uploaded',
    label: 'Delivered',
    description:
      'When a signed proof of delivery arrives for the last stop, marks the '
      + 'load delivered. Set it to suggest to decide that yourself.',
    defaultMode: 'auto',
  },
  {
    key: 'document.uploaded.receipt',
    event: 'document.uploaded',
    label: 'Receipts',
    description:
      'Reads a receipt a driver photographed and offers it as a cost or a '
      + 'tank of fuel. You check the figures against the photo before it is '
      + 'filed.',
    defaultMode: 'suggest',
  },
  {
    key: 'document.uploaded.lumper',
    event: 'document.uploaded',
    label: 'Lumper receipts',
    description:
      'When a driver sends a lumper receipt, offers it as a charge to bill the '
      + 'customer and pay the driver back. You type the amount from the receipt.',
    defaultMode: 'suggest',
  },
  {
    key: 'load.dispatched.tell_driver',
    event: 'load.dispatched',
    label: 'New load alert',
    description:
      'Sends a notification to the driver\u2019s phone when you dispatch a load '
      + 'to them, with where and when the first stop is.',
    defaultMode: 'auto',
  },
  {
    key: 'stop.rescheduled.tell_driver',
    event: 'stop.rescheduled',
    label: 'Changed appointment',
    description:
      'Tells the driver when an appointment moves on a load they are already '
      + 'running. Loads nobody is driving yet are left alone.',
    defaultMode: 'auto',
  },
  {
    key: 'load.delivered.invoice',
    event: 'load.delivered',
    label: 'Invoicing',
    description:
      'When a load is delivered, drafts the invoice from its billable '
      + 'charges. Sending it is always yours to do.',
    defaultMode: 'auto',
  },
  {
    key: 'week.closed.approve',
    event: 'week.closed',
    label: 'Weekly pay',
    description:
      'When the week closes, drafts a settlement for every driver and puts '
      + 'them on Today to be approved. Nothing is paid until you say so.',
    defaultMode: 'suggest',
  },
  {
    key: 'settlement.approved.tell_driver',
    event: 'settlement.approved',
    label: 'Pay is ready',
    description:
      'When a settlement is approved, tells that driver their pay statement '
      + 'is on their phone. Nothing in the office has to happen.',
    defaultMode: 'auto',
  },
  {
    key: 'fuel_import.completed',
    event: 'fuel_import.completed',
    label: 'Fuel imports',
    description:
      'When a fuel-card file is imported, puts each purchase on the truck it '
      + 'belongs to and the load it was running. Anything it cannot place is '
      + 'left for you on the Fuel screen.',
    defaultMode: 'auto',
  },
  {
    key: 'load.booked.miles',
    event: 'load.booked',
    label: 'Miles',
    description:
      'When a load is booked without miles on it, works out roughly how far '
      + 'it goes and offers the figure. Miles decide driver pay, the fuel '
      + 'estimate and IFTA, so a load without them costs you three ways.',
    defaultMode: 'suggest',
  },
  {
    key: 'quarter.closed.draft',
    event: 'quarter.closed',
    label: 'IFTA',
    description:
      'When a quarter ends, works the IFTA return out from the miles and the '
      + 'fuel and puts it on Today to be looked at. Nothing is filed for you.',
    defaultMode: 'suggest',
  },
  {
    key: 'invoice.overdue.remind',
    event: 'invoice.overdue',
    label: 'Overdue',
    description:
      'A card when an invoice goes past its due date, and again if it gets '
      + 'worse. Chasing a broker is always yours to do.',
    defaultMode: 'suggest',
  },
  {
    key: 'maintenance.due.work_order',
    event: 'maintenance.due',
    label: 'Service due',
    description:
      'A card when a service comes round on miles or on the calendar, and '
      + 'again if it goes past. Accepting it opens a planned work order; '
      + 'nothing books the shop for you.',
    defaultMode: 'suggest',
  },
  {
    key: 'compliance.expiring.alert',
    event: 'compliance.expiring',
    label: 'Expiring paperwork',
    description:
      'A card 30 days before a CDL, medical card, registration, insurance or '
      + 'inspection expires, and again at 7 days.',
    defaultMode: 'suggest',
  },
];

export function isAutomationMode(value: string): value is AutomationMode {
  return (AUTOMATION_MODES as readonly string[]).includes(value);
}

export function rulesForEvent(event: string): readonly AutomationRule[] {
  return AUTOMATION_RULES.filter((rule) => rule.event === event);
}

/**
 * What a carrier can choose for each rule, in words.
 *
 * Three kinds of rule, and only the first has three real choices:
 * - ones that can do the step themselves (mark a load in transit, draft the
 *   invoice): do it, suggest it on Today, or off;
 * - ones that tell a driver something: on or off, since a message is either
 *   sent or not;
 * - ones that can only ever suggest (detention, an expiring CDL): on or off.
 * "auto" on a suggest-only rule would change nothing (the worker gives the
 * card either way), so it is not offered as if it did.
 */
const ACTS_ALONE = new Set([
  'stop.departed.in_transit',
  'document.uploaded.delivered',
  'load.delivered.invoice',
  'fuel_import.completed',
]);

export type ModeChoice = { value: AutomationMode; label: string };

export function modeChoices(key: string): ModeChoice[] {
  if (ACTS_ALONE.has(key)) {
    return [
      { value: 'auto', label: 'Do it automatically' },
      { value: 'suggest', label: 'Suggest it on Today' },
      { value: 'off', label: 'Off' },
    ];
  }
  const on = defaultModeFor(key) === 'off' ? 'suggest' : defaultModeFor(key);
  // The same words as the three-way rules, so one screen does not say "On"
  // in one row and "Suggest it on Today" in the next for the same thing.
  return [
    { value: on, label: on === 'suggest' ? 'Suggest it on Today' : 'Do it automatically' },
    { value: 'off', label: 'Off' },
  ];
}

/** The rules a carrier sets, in the order Settings lists them. The test ping is not one. */
export function settableRules(): readonly AutomationRule[] {
  return AUTOMATION_RULES.filter((rule) => rule.key !== 'test.ping.acknowledge');
}

/** A stored mode shown as one of the rule's own choices (an old "auto" on an on/off rule reads as On). */
export function shownMode(key: string, mode: AutomationMode): AutomationMode {
  const choices = modeChoices(key);
  if (choices.some((choice) => choice.value === mode)) return mode;
  return mode === 'off' ? 'off' : choices[0]!.value;
}

export function defaultModeFor(key: string): AutomationMode {
  return AUTOMATION_RULES.find((rule) => rule.key === key)?.defaultMode ?? 'off';
}

/**
 * The small grey label above a Today row. Falls back to the raw event type, so
 * a rule added without a label is visible rather than invisible.
 */
/**
 * Cards that are not a rule's doing but a problem the worker ran into, and so
 * have no mode to set and nothing to switch off.
 */
const WORKER_LABELS: Record<string, string> = {
  'driver.fact.refused': 'Driver app',
  'driver.renewal': 'Driver paperwork',
  // Raised by the driver themselves, through question_settlement_line, so it
  // belongs to no rule.
  'settlement.questioned': 'Pay query',
};

export function suggestionLabelFor(type: string): string {
  return (
    AUTOMATION_RULES.find((rule) => rule.event === type || rule.key === type)?.label
    ?? WORKER_LABELS[type]
    ?? type
  );
}

/**
 * A card that is followed rather than accepted.
 *
 * Most cards do something when you accept them: they put a driver on a load,
 * they add a charge. A rate con card cannot, because the whole point of the
 * review step is that a person looks at the draft before a load exists. So the
 * card carries a link to the screen instead, and the button says what it does.
 */
export type SuggestionLink = { href: string; label: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The button on a card that does something, named for what it does. "Accept"
 * on every card meant nothing: accepting an expiring document, accepting a
 * detention charge. The words follow the approved Today screen.
 */
const BUTTONS: Record<string, string> = {
  assign_suggested_driver: 'Assign',
  move_load_in_transit: 'Mark in transit',
  move_load_delivered: 'Mark delivered',
  draft_invoice_for_load: 'Create invoice',
  add_detention_charge: 'Add charge',
  add_lumper_charge: 'Add charge',
  set_load_miles: 'Set miles',
  open_work_order: 'Open work order',
  match_fuel_now: 'Match fuel',
  file_receipt: 'File receipt',
  acknowledge: 'Got it',
};

export function suggestionButton(actionName: string | null): string {
  return (actionName === null ? undefined : BUTTONS[actionName]) ?? 'Do it';
}

export function suggestionLink(
  actionName: string | null,
  params: Record<string, unknown>,
): SuggestionLink | null {
  // Paperwork running out: the page where the renewal is uploaded.
  if (actionName === 'open_paperwork') {
    const subjectId = typeof params.subjectId === 'string' ? params.subjectId : null;
    if (subjectId === null || !UUID.test(subjectId)) return null;
    const driver = params.subjectKind === 'driver';

    return {
      href: driver ? `/fleet/drivers/${subjectId}` : `/fleet/units/${subjectId}`,
      label: 'Upload renewal',
    };
  }

  if (actionName === 'review_rate_con' || actionName === 'open_document') {
    const documentId = typeof params.documentId === 'string' ? params.documentId : null;
    if (documentId === null || !UUID.test(documentId)) return null;

    return {
      href: `/loads/new?document=${documentId}`,
      label: actionName === 'review_rate_con' ? 'Review' : 'Open it',
    };
  }

  // An invoice is read before it is sent, every time, so this card leads to
  // it rather than doing anything.
  if (actionName === 'open_invoice') {
    const invoiceId = typeof params.invoiceId === 'string' ? params.invoiceId : null;
    if (invoiceId === null || !UUID.test(invoiceId)) return null;

    return { href: `/billing/invoices/${invoiceId}`, label: 'Open invoice' };
  }

  // A quarter's return: read before it is typed into a state portal.
  if (actionName === 'open_ifta') {
    const year = typeof params.year === 'number' ? params.year : null;
    const quarter = typeof params.quarter === 'number' ? params.quarter : null;

    return {
      href: year === null || quarter === null ? '/costs/ifta' : `/costs/ifta?q=${year}-${quarter}`,
      label: 'Build the return',
    };
  }

  // A receipt a stand-in invented figures for: the Costs screen, where
  // somebody types what the photograph actually says.
  if (actionName === 'open_costs') {
    return { href: '/costs', label: 'Open Costs' };
  }

  // A driver asking about a line: accounting reads the settlement, decides,
  // and puts any correction on next week. Nothing to accept.
  if (actionName === 'open_settlement') {
    const settlementId = typeof params.settlementId === 'string' ? params.settlementId : null;
    if (settlementId === null || !UUID.test(settlementId)) return null;

    return { href: `/pay/${settlementId}`, label: 'Open settlement' };
  }

  // A week's pay is read before it is approved, and approving eight people's
  // settlements is not something to do by clicking Accept on a card.
  if (actionName === 'open_settlements') {
    const periodStart = typeof params.periodStart === 'string' ? params.periodStart : null;

    return {
      href: periodStart === null ? '/pay' : `/pay?period=${periodStart}`,
      label: 'Review pay',
    };
  }

  return null;
}
