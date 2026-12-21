import type { Rule } from './types';

/**
 * A rate confirmation has been uploaded and read. Somebody has to check it.
 *
 * docs/spec/spec.md, Event catalog — document.uploaded (rate_con): "AI extracts
 * a draft load. Suggest: review the load."
 *
 * Suggest, never auto, and that is not a setting anybody should change: the
 * draft is one model's claim about a scanned page, and a load created from it
 * unseen would be dispatched to a driver at a time and a place nobody checked.
 * The card is the review step the spec asks for.
 *
 * A document that could not be read gets a card too. An upload that produces
 * silence is worse than one that produces bad news — the office would find out
 * when the broker rang.
 */
export const documentUploadedRule: Rule = {
  key: 'document.uploaded.review',
  needs: 'document_reading',
  handle: (event, facts) => {
    const reading = facts?.reading ?? null;
    if (reading === null) return [];
    // Not a rate con, or nothing happened: the photograph rules handle the
    // rest of what a driver sends.
    if (reading.draft === null && reading.because === null) return [];

    // One card per document: a re-read updates it rather than stacking another.
    const dedupeKey = `document.uploaded:${reading.documentId}`;
    const shared = {
      kind: 'suggest' as const,
      type: event.type,
      dedupeKey,
      subjectType: 'document',
      subjectId: reading.documentId,
    };

    if (reading.draft === null) {
      return [
        {
          ...shared,
          // Read, but not bookable as it is: usually a BOL or a manifest,
          // which has stops and no rate. Not "could not be read" — it was.
          title: 'Rate con needs a look',
          detail: reading.because ?? 'Nothing could be read from it.',
          actionName: 'open_document',
          actionParams: { documentId: reading.documentId },
        },
      ];
    }

    const from = reading.draft.brokerName;
    const stops = reading.draft.stops;
    const lane =
      stops.length >= 2 && stops[0]?.city !== null && stops[stops.length - 1]?.city !== null
        ? `${stops[0]?.city} to ${stops[stops.length - 1]?.city}`
        : null;

    return [
      {
        ...shared,
        title: from === null ? 'A rate con is ready to check' : `Rate con from ${from}`,
        detail: [
          lane === null ? null : lane,
          reading.standIn
            ? 'This draft was not read from the document: document reading is not switched on.'
            : 'Nothing is saved until you confirm it.',
        ]
          .filter((part): part is string => part !== null)
          .join(' · '),
        actionName: 'review_rate_con',
        actionParams: { documentId: reading.documentId },
      },
    ];
  },
};
