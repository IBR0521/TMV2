import { describe, expect, it } from 'vitest';
import { isUsTimezone, zoneForState } from '@/domain/facilities';

const FALLBACK = 'America/Chicago';

describe('which clock a dock keeps', () => {
  it('puts a Georgia dock on Eastern', () => {
    // The case this was written for: seven Costco stores in Georgia, read off
    // a document as "04:00", which means 04:00 there and not in the office.
    expect(zoneForState('GA', FALLBACK)).toBe('America/New_York');
  });

  it('reads a state however it is written', () => {
    expect(zoneForState('ga', FALLBACK)).toBe('America/New_York');
    expect(zoneForState(' Ga ', FALLBACK)).toBe('America/New_York');
  });

  it('knows the four mainland zones and the two outside them', () => {
    expect(zoneForState('TX', FALLBACK)).toBe('America/Chicago');
    expect(zoneForState('CO', FALLBACK)).toBe('America/Denver');
    expect(zoneForState('CA', FALLBACK)).toBe('America/Los_Angeles');
    expect(zoneForState('AK', FALLBACK)).toBe('America/Anchorage');
    expect(zoneForState('HI', FALLBACK)).toBe('Pacific/Honolulu');
  });

  it('keeps Arizona off daylight saving', () => {
    expect(zoneForState('AZ', FALLBACK)).toBe('America/Phoenix');
  });

  it('falls back when there is no state to read', () => {
    // Never absent: a stop cannot have a missing zone, and the carrier's own
    // is wrong for a distant dock but always there.
    expect(zoneForState(null, FALLBACK)).toBe(FALLBACK);
    expect(zoneForState('', FALLBACK)).toBe(FALLBACK);
    expect(zoneForState('Ontario', FALLBACK)).toBe(FALLBACK);
  });

  it('only ever names a zone the facility screen can show', () => {
    // A zone the Select has no option for would be a facility nobody can
    // edit without changing it to something else first.
    const states = ['GA', 'TX', 'CO', 'CA', 'AK', 'HI', 'AZ', 'NY', 'FL', 'IL', 'WA', 'ME'];
    for (const state of states) {
      expect(isUsTimezone(zoneForState(state, FALLBACK))).toBe(true);
    }
  });
});
