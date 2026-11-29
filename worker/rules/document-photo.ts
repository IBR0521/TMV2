import type { Rule } from './types';

/**
 * A photograph the driver sent, looked at before anybody relies on it.
 *
 * docs/build-plan.md, phase 4 step 7: "An unreadable photo creates a Retake
 * request on the driver's load and a suggestion for the dispatcher."
 *
 * The retake itself is written on the document by the pipeline, because the
 * driver app reads it there and needs it whether or not this rule runs. What
 * this adds is the office's half: a dispatcher cannot see that a driver is
 * being asked for another photo, and a load waiting on paperwork is their
 * problem to chase.
 */
export const documentPhotoRule: Rule = {
  key: 'document.uploaded.check',
  needs: 'document_photo',
  handle: (event, facts) => {
    const photo = facts?.photo ?? null;
    if (photo === null || photo.look.kind === null) return [];

    const outcome = photo.look.outcome;
    if (outcome === null) return [];

    const number = photo.loadNumber === null ? 'a load' : `#${photo.loadNumber}`;
    const who = photo.driverName ?? 'The driver';

    if (outcome.retake !== null) {
      const card = {
        kind: 'suggest' as const,
        type: event.type,
        title: `${who} has been asked to photograph ${number}'s paperwork again`,
        detail: outcome.retake,
        dedupeKey: `document.retake:${photo.look.documentId}`,
        subjectType: 'load',
        subjectId: photo.look.loadId,
        actionName: 'acknowledge',
      };

      // And the driver, on the phone, because they are the only person who
      // can fix it and only while they are still near the paper. Phase 4b
      // could only wait for them to look at the app; this is the point of
      // notifications existing at all.
      if (photo.driverId === null) return [card];

      return [
        card,
        {
          kind: 'notify',
          driverId: photo.driverId,
          title: 'Take that photo again',
          body: outcome.retake,
          href: '/d/capture',
          tag: `retake:${photo.look.documentId}`,
        },
      ];
    }

    if (outcome.tellTheOffice !== null) {
      return [
        {
          kind: 'suggest',
          type: event.type,
          title: `Check the paperwork on ${number}`,
          detail: outcome.tellTheOffice,
          dedupeKey: `document.check:${photo.look.documentId}`,
          subjectType: 'load',
          subjectId: photo.look.loadId,
          actionName: 'acknowledge',
        },
      ];
    }

    return [];
  },
};

/**
 * A signed proof of delivery on the last stop: the load is delivered.
 *
 * docs/spec/spec.md, Event catalog — document.uploaded (pod): "POD on the last
 * stop. Load marked delivered. Auto."
 *
 * Everything has to line up before this acts: the driver said it was a POD,
 * the reader agrees it is one, somebody signed it, it is on the last stop, and
 * the load is actually in transit. Delivering a load is what lets an invoice
 * go out, so a wrong one is money.
 *
 * And a stand-in verdict never delivers anything. On a laptop with no API key
 * the reader invents "readable, signed", and a load delivered on an invented
 * verdict is the worst thing this phase could do — so there it offers the card
 * instead, which is what the mode would have done anyway.
 */
export const podDeliveredRule: Rule = {
  key: 'document.uploaded.delivered',
  needs: 'document_photo',
  handle: (_event, facts) => {
    const photo = facts?.photo ?? null;
    if (photo === null || photo.look.loadId === null) return [];
    if (photo.look.kind !== 'pod') return [];
    if (!photo.isLastStop) return [];
    if (photo.loadStatus !== 'in_transit') return [];
    if (photo.look.outcome?.provesDelivery !== true) return [];

    const number = photo.loadNumber === null ? 'A load' : `#${photo.loadNumber}`;

    const card = {
      title: `${number} has a signed POD on its last stop`,
      detail: photo.look.standIn
        ? 'Nothing read that document: no reading key is set up yet. Accepting marks it delivered.'
        : 'Accepting marks it delivered.',
      dedupeKey: `document.delivered:${photo.look.loadId}`,
      actionName: 'move_load_delivered',
      actionParams: { loadId: photo.look.loadId },
    };

    if (photo.look.standIn) {
      return [
        {
          kind: 'suggest',
          type: 'document.uploaded',
          subjectType: 'load',
          subjectId: photo.look.loadId,
          ...card,
        },
      ];
    }

    return [
      {
        kind: 'auto',
        actionName: 'move_load',
        actionParams: { loadId: photo.look.loadId, to: 'delivered' },
        audit: 'load.delivered',
        subjectType: 'load',
        subjectId: photo.look.loadId,
        undo: { actionName: 'move_load', loadId: photo.look.loadId, to: 'in_transit' },
        asCard: card,
      },
    ];
  },
};
