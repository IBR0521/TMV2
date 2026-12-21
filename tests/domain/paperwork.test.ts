import { describe, expect, it } from 'vitest';
import { paperMissing, paperworkBlock, PACKET_KINDS, type HeldPaper } from '@/domain/paperwork';

const paper = (kind: string, more: Partial<HeldPaper> = {}): HeldPaper => ({
  kind,
  extractionStatus: 'confirmed',
  retake: null,
  ...more,
});

describe('paperworkBlock', () => {
  it('blocks a load with no POD, and lifts the moment one is there', () => {
    expect(paperworkBlock(['pod'], [{ loadNumber: '1000', papers: [paper('rate_con')] }])).toBe(
      'Missing POD',
    );
    expect(
      paperworkBlock(['pod'], [{ loadNumber: '1000', papers: [paper('rate_con'), paper('pod')] }]),
    ).toBeNull();
  });

  it('does not count a POD the driver was asked to send again, or one nothing could open', () => {
    expect(
      paperworkBlock(['pod'], [{ loadNumber: '1000', papers: [paper('pod', { retake: 'Too blurry' })] }]),
    ).toBe('Missing POD');
    expect(
      paperworkBlock(['pod'], [
        { loadNumber: '1000', papers: [paper('pod', { extractionStatus: 'failed' })] },
      ]),
    ).toBe('Missing POD');
  });

  it("counts a POD still waiting for its check: it is the carrier's paper either way", () => {
    expect(
      paperworkBlock(['pod'], [
        { loadNumber: '1000', papers: [paper('pod', { extractionStatus: 'uploaded' })] },
      ]),
    ).toBeNull();
  });

  it('asks for nothing when the carrier requires nothing', () => {
    expect(paperworkBlock([], [{ loadNumber: '1000', papers: [] }])).toBeNull();
  });

  it('names every missing kind, and the load that is short on a multi-load invoice', () => {
    expect(paperworkBlock(['pod', 'bol'], [{ loadNumber: '1000', papers: [] }])).toBe(
      'Missing POD and BOL',
    );
    expect(
      paperworkBlock(['pod'], [
        { loadNumber: '1000', papers: [paper('pod')] },
        { loadNumber: '1001', papers: [] },
      ]),
    ).toBe('Missing POD on #1001');
  });
});

describe('paperMissing', () => {
  it('lists what the packet has not got, in words', () => {
    expect(paperMissing(PACKET_KINDS, [paper('pod')])).toEqual(['rate con', 'BOL']);
  });
});

describe('a rate con the AI could not read', () => {
  // #1000's rate con: refused by the reader, typed in by hand, and a perfectly
  // good PDF. It was left out of the packet as though it were a blurred photo.
  it('still counts as the rate con', () => {
    expect(paperMissing(['rate_con'], [paper('rate_con', { extractionStatus: 'failed' })])).toEqual([]);
  });
});
