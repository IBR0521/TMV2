/**
 * What to do with a photograph of paperwork.
 *
 * Pure: no database, no network, no clock. A model looks at the photo and
 * says what it sees; this decides what happens next, and the distinction it
 * draws is the one that matters to a driver standing at a gate:
 *
 *   * Nobody can read it  -> ask for another photo. The driver is the only
 *     person who can fix that, and only while they are still there.
 *   * Anything else       -> keep it and tell the office. A driver who picked
 *     the wrong button, or a POD nobody signed, is not something to make
 *     somebody re-photograph a piece of paper over.
 *
 * docs/build-plan.md, phase 4 step 7: "An unreadable photo creates a Retake
 * request on the driver's load and a suggestion for the dispatcher."
 */
export const PHOTO_KINDS = ['bol', 'pod', 'receipt', 'lumper'] as const;

export type PhotoKind = (typeof PHOTO_KINDS)[number];

export function isPhotoKind(value: string): value is PhotoKind {
  return (PHOTO_KINDS as readonly string[]).includes(value);
}

const PHOTO_LABELS: Record<PhotoKind, string> = {
  bol: 'Bill of lading',
  pod: 'Proof of delivery',
  receipt: 'Receipt',
  lumper: 'Lumper receipt',
};

export function photoKindLabel(kind: PhotoKind): string {
  return PHOTO_LABELS[kind];
}

/** What the reader says it saw. Every field is a claim, not a fact. */
export type PhotoVerdict = {
  /** What it looks like, which may not be what the driver said it was. */
  kind: PhotoKind | 'something_else';
  /** Whether the writing on it can be made out at all. */
  readable: boolean;
  /** Only for a POD: whether anybody signed it. Null otherwise. */
  signed: boolean | null;
  /** What is wrong with it, in words a driver can act on. */
  problems: string[];
};

export type PhotoOutcome = {
  /** Keep the photograph on the load. */
  keep: boolean;
  /** What to ask the driver for, or null if nothing. */
  retake: string | null;
  /** What the office should know, or null if nothing. */
  tellTheOffice: string | null;
  /**
   * Whether this POD is good enough to deliver the load by itself. False for
   * everything that is not a signed, readable POD.
   */
  provesDelivery: boolean;
};

/**
 * What happens to this photograph.
 *
 * `expected` is what the driver said they were photographing. It is taken
 * seriously: the driver was standing in front of the paper and the model was
 * not, so a disagreement is reported and not acted on.
 */
export function judgePhoto(verdict: PhotoVerdict, expected: PhotoKind): PhotoOutcome {
  if (!verdict.readable) {
    const why = verdict.problems.length === 0 ? 'It cannot be read.' : verdict.problems.join(' ');

    return {
      // Kept anyway: it is evidence that the driver did the right thing at the
      // right time, even if nobody can read it.
      keep: true,
      retake: `${why} Take it again, in better light if you can.`,
      tellTheOffice: null,
      provesDelivery: false,
    };
  }

  const mismatch =
    verdict.kind !== expected && verdict.kind !== 'something_else'
      ? `Sent as a ${photoKindLabel(expected).toLowerCase()}, but it looks like a `
        + `${photoKindLabel(verdict.kind).toLowerCase()}.`
      : null;

  // A delivery nobody signed for is not proof of delivery, and the office
  // should hear about it before the invoice goes out rather than after the
  // broker short-pays it.
  const unsigned =
    expected === 'pod' && verdict.signed === false
      ? 'Nobody signed it. The broker may refuse the invoice without a signature.'
      : null;

  return {
    keep: true,
    retake: null,
    tellTheOffice: [mismatch, unsigned].filter((part) => part !== null).join(' ') || null,
    // Everything has to line up: the driver said POD, the reader agrees it
    // is one, and somebody signed it. A photo the reader calls something
    // else does not deliver a load, however signed it looks — including one
    // it could not identify at all.
    provesDelivery: expected === 'pod' && verdict.kind === 'pod' && verdict.signed === true,
  };
}
