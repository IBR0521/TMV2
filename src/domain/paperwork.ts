/**
 * Which paperwork a load has, and whether its invoice may go out.
 *
 * docs/spec/flows.md, flow 3: "BOL missing from the packet — the invoice
 * stays in draft with the reason shown: 'Missing BOL'."
 *
 * One rule, used in two places: by the worker when it drafts the invoice, and
 * by the office every time the invoice is shown or sent. It used to be worked
 * out once, at drafting, and stored; a POD that arrived the next morning then
 * changed nothing, and the invoice stayed "Missing POD" for good with the POD
 * sitting on the load.
 */
export type HeldPaper = {
  kind: string;
  extractionStatus: string;
  /** Set when the office asked the driver to send it again. */
  retake: string | null;
};

/** What goes in the packet behind an invoice, in the order a broker reads it. */
export const PACKET_KINDS = ['rate_con', 'bol', 'pod'] as const;

const WORDS: Record<string, string> = {
  pod: 'POD',
  rate_con: 'rate con',
  bol: 'BOL',
};

export function paperWords(kind: string): string {
  return WORDS[kind] ?? kind;
}

/**
 * Whether a paper can go in front of a broker.
 *
 * Not one the driver was asked to retake, and not a photograph nothing could
 * open. A rate con is different: "failed" on a rate con means the AI could
 * not turn it into a load, which says nothing about the PDF itself — it is
 * still the broker's own document, and the one they match the invoice to.
 */
export function paperUsable(paper: HeldPaper): boolean {
  if (paper.retake !== null) return false;
  if (paper.kind === 'rate_con') return true;
  return paper.extractionStatus !== 'failed';
}

/** The kinds a load really has. */
export function paperHeld(papers: readonly HeldPaper[]): Set<string> {
  return new Set(papers.filter(paperUsable).map((paper) => paper.kind));
}

/** Which of `kinds` a load has not got, in words. */
export function paperMissing(kinds: readonly string[], papers: readonly HeldPaper[]): string[] {
  const held = paperHeld(papers);
  return kinds.filter((kind) => !held.has(kind)).map(paperWords);
}

/**
 * Why an invoice cannot be sent yet, or null when it can.
 *
 * `required` is the carrier's own list from Settings → Invoicing. An invoice
 * covering several loads names the load that is short, because "Missing POD"
 * on a five-load invoice sends somebody through all five.
 */
export function paperworkBlock(
  required: readonly string[],
  loads: readonly { loadNumber: string | null; papers: readonly HeldPaper[] }[],
): string | null {
  const short = loads
    .map((load) => ({ load, missing: paperMissing(required, load.papers) }))
    .filter((entry) => entry.missing.length > 0);

  if (short.length === 0) return null;

  if (loads.length === 1) return `Missing ${short[0]?.missing.join(' and ')}`;

  return `Missing ${short
    .map((entry) =>
      entry.load.loadNumber === null
        ? entry.missing.join(' and ')
        : `${entry.missing.join(' and ')} on #${entry.load.loadNumber}`,
    )
    .join('; ')}`;
}
