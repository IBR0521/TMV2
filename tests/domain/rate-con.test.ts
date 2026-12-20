import { describe, expect, it } from 'vitest';
import {
  checkDraft,
  draftRateCents,
  isUsState,
  matchCustomer,
  matchFacility,
  normalizeName,
  worthReadingAgain,
  type RateConDraft, isWholeDay, wholeDayWindow } from '@/domain/rate-con';

/**
 * The model is a reader, not an authority. Everything it returns is a claim
 * about a document, and a claim that fails arithmetic is wrong however
 * confident it sounded — which is what these tests are for.
 */
function draft(over: Partial<RateConDraft> = {}): RateConDraft {
  return {
    brokerName: 'Northline Logistics',
    brokerMcNumber: '883102',
    brokerRef: 'NL-883102',
    totalRateCents: 271_200,
    charges: [
      { kind: 'linehaul', description: null, amountCents: 252_000 },
      { kind: 'fuel_surcharge', description: null, amountCents: 19_200 },
    ],
    stops: [
      {
        type: 'pickup',
        name: 'Northline Dallas DC',
        address: '4700 Sunbelt Drive',
        city: 'Dallas',
        state: 'TX',
        zip: '75236',
        apptStart: '2026-11-30T08:00',
        apptEnd: '2026-11-30T10:00',
        reference: 'PO 44182',
      },
      {
        type: 'delivery',
        name: 'Atlanta Crossdock',
        address: '1890 Fulton Industrial Boulevard',
        city: 'Atlanta',
        state: 'GA',
        zip: '30336',
        apptStart: '2026-12-01T14:00',
        apptEnd: '2026-12-01T16:00',
        reference: null,
      },
    ],
    totalMiles: 790,
    uncertain: [],
    ...over,
  };
}

describe('a clean reading', () => {
  it('is usable, with nothing to query', () => {
    const checked = checkDraft(draft());

    expect(checked.usable).toBe(true);
    expect(checked.problems).toEqual([]);
    expect(checked.uncertain).toEqual([]);
  });

  it('keeps whatever the reader was unsure about', () => {
    const checked = checkDraft(draft({ uncertain: ['stops.0.apptStart'] }));

    expect(checked.usable).toBe(true);
    expect(checked.uncertain).toEqual(['stops.0.apptStart']);
  });
});

describe('arithmetic', () => {
  // The commonest misreading: a figure picked up from the wrong line.
  it('refuses charges that do not add up to the printed rate', () => {
    const checked = checkDraft(
      draft({
        charges: [{ kind: 'linehaul', description: null, amountCents: 250_000 }],
      }),
    );

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]?.field).toBe('charges');
    expect(checked.problems[0]?.what).toContain('250000');
    expect(checked.problems[0]?.what).toContain('271200');
  });

  it('accepts a rate with no lines broken out', () => {
    expect(checkDraft(draft({ charges: [] })).usable).toBe(true);
  });

  it('refuses a document with no money on it at all', () => {
    const checked = checkDraft(draft({ totalRateCents: null, charges: [] }));

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]?.what).toBe('no rate on the document');
  });

  it('refuses a charge that is not a kind we know', () => {
    const checked = checkDraft(
      draft({
        totalRateCents: 100,
        charges: [{ kind: 'bribe' as never, description: null, amountCents: 100 }],
      }),
    );

    expect(checked.problems.some((problem) => problem.field === 'charges.0.kind')).toBe(true);
  });
});

describe('the stops', () => {
  it('refuses a document with nowhere to pick up', () => {
    const checked = checkDraft(draft({ stops: [draft().stops[1]!] }));

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]?.what).toBe('no pickup on the document');
  });

  it('refuses a document with nowhere to deliver', () => {
    const checked = checkDraft(draft({ stops: [draft().stops[0]!] }));

    expect(checked.problems[0]?.what).toBe('no delivery on the document');
  });

  it('refuses a state that is not a state', () => {
    const stops = draft().stops;
    const checked = checkDraft(
      draft({ stops: [{ ...stops[0]!, state: 'TEXAS' }, stops[1]!] }),
    );

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]?.what).toContain('not a state code');
  });

  it('knows the district and Puerto Rico', () => {
    expect(isUsState('DC')).toBe(true);
    expect(isUsState('PR')).toBe(true);
    expect(isUsState('tx')).toBe(true);
    expect(isUsState('XX')).toBe(false);
  });

  it('refuses something that is not a time', () => {
    const stops = draft().stops;
    const checked = checkDraft(
      draft({ stops: [{ ...stops[0]!, apptStart: 'first thing Monday' }, stops[1]!] }),
    );

    expect(checked.usable).toBe(false);
    expect(checked.problems[0]?.field).toBe('stops.0.apptStart');
  });

  // A multi-stop load can be printed in any order, so this is a question and
  // not a refusal.
  it('queries a delivery before its pickup rather than refusing it', () => {
    const stops = draft().stops;
    const checked = checkDraft(
      draft({ stops: [stops[0]!, { ...stops[1]!, apptStart: '2026-11-29T14:00' }] }),
    );

    expect(checked.usable).toBe(true);
    expect(checked.uncertain).toContain('stops.1.apptStart');
  });
});

describe('what it asks about', () => {
  it('asks who the load is for when nothing identifies the broker', () => {
    const checked = checkDraft(draft({ brokerName: null, brokerMcNumber: null }));

    expect(checked.usable).toBe(true);
    expect(checked.uncertain).toContain('brokerName');
  });

  it('asks for the reference when there is none', () => {
    expect(checkDraft(draft({ brokerRef: null })).uncertain).toContain('brokerRef');
  });

  it('refuses a mileage nobody could drive', () => {
    expect(checkDraft(draft({ totalMiles: 99_000 })).usable).toBe(false);
  });
});

describe('the rate', () => {
  it('is what the document printed', () => {
    expect(draftRateCents(draft())).toBe(271_200);
  });

  it('falls back to the sum of the lines', () => {
    expect(draftRateCents(draft({ totalRateCents: null }))).toBe(271_200);
  });

  it('is nothing when there is nothing', () => {
    expect(draftRateCents(draft({ totalRateCents: null, charges: [] }))).toBe(0);
  });
});

describe('matching the broker', () => {
  const customers = [
    { id: 'northline', name: 'Northline Logistics LLC', mcNumber: 'MC-883102' },
    { id: 'pelham', name: 'Pelham Freight Brokers, Inc.', mcNumber: null },
    { id: 'gulf', name: 'Gulf Lane', mcNumber: '420881' },
  ];

  it('matches on the MC number however it is written', () => {
    expect(matchCustomer({ brokerName: null, brokerMcNumber: '883102' }, customers)).toBe('northline');
    expect(matchCustomer({ brokerName: null, brokerMcNumber: 'MC 420881' }, customers)).toBe('gulf');
  });

  it('matches on the name once the legal suffix is off', () => {
    expect(
      matchCustomer({ brokerName: 'Pelham Freight Brokers', brokerMcNumber: null }, customers),
    ).toBe('pelham');
  });

  // A wrong broker is found at invoicing, by which time somebody has been paid
  // or not paid, so a resemblance is not a match.
  it('refuses a resemblance', () => {
    expect(matchCustomer({ brokerName: 'Northline', brokerMcNumber: null }, customers)).toBeNull();
    expect(
      matchCustomer({ brokerName: 'Gulf Lane Transport', brokerMcNumber: null }, customers),
    ).toBeNull();
  });

  it('believes the MC number over the name', () => {
    expect(
      matchCustomer({ brokerName: 'Gulf Lane', brokerMcNumber: '883102' }, customers),
    ).toBe('northline');
  });

  it('finds nobody when the document names nobody', () => {
    expect(matchCustomer({ brokerName: null, brokerMcNumber: null }, customers)).toBeNull();
  });
});

describe('matching the dock', () => {
  const facilities = [
    { id: 'sunbelt', name: 'Northline Dallas DC', address: '4700 Sunbelt Drive, Dallas, TX 75236' },
    { id: 'fortworth', name: 'Westside Dock', address: '4700 Sunbelt Drive, Fort Worth, TX 76106' },
  ];

  it('matches on the name', () => {
    expect(
      matchFacility({ name: 'northline dallas dc', address: null, city: null }, facilities),
    ).toBe('sunbelt');
  });

  it('matches on the street number and the town', () => {
    expect(
      matchFacility({ name: 'Dock 4', address: '4700 Sunbelt Dr', city: 'Dallas' }, facilities),
    ).toBe('sunbelt');
  });

  // The same street number in another town is another dock.
  it('does not cross towns', () => {
    expect(
      matchFacility({ name: 'Dock 4', address: '4700 Sunbelt Dr', city: 'Houston' }, facilities),
    ).toBeNull();
  });

  it('needs more than a town', () => {
    expect(matchFacility({ name: null, address: null, city: 'Dallas' }, facilities)).toBeNull();
  });
});

describe('normalizing a business name', () => {
  it('takes the suffix off and nothing else', () => {
    expect(normalizeName('Northline Logistics, LLC')).toBe('northline logistics');
    expect(normalizeName('Pelham Freight Brokers Inc.')).toBe('pelham freight brokers');
    expect(normalizeName('  GULF   LANE  ')).toBe('gulf lane');
  });

  it('leaves a name that is only a suffix alone', () => {
    expect(normalizeName('Company')).toBe('company');
  });
});

describe('reading it again on the dearer model', () => {
  const stopsOf = (types: Array<'pickup' | 'delivery'>) =>
    types.map((type) => ({ ...draft().stops[0]!, type }));

  it('does not, when the reading was good', () => {
    expect(worthReadingAgain(checkDraft(draft()))).toBe(false);
  });

  it('does, when the lines do not add up', () => {
    const wrong = draft({ totalRateCents: 300_000 });
    expect(worthReadingAgain(checkDraft(wrong))).toBe(true);
  });

  it('does not, when there is no pickup and no rate: that is not a rate con', () => {
    const bol = draft({ totalRateCents: null, charges: [], stops: stopsOf(['delivery']) });
    expect(worthReadingAgain(checkDraft(bol))).toBe(false);
  });

  it('does not, when there are stops but no money', () => {
    const bol = draft({ totalRateCents: null, charges: [] });
    expect(worthReadingAgain(checkDraft(bol))).toBe(false);
  });

  it('does not, when there are no stops at all', () => {
    expect(worthReadingAgain(checkDraft(draft({ stops: [] })))).toBe(false);
  });

  it('does, when only the pickup is missing: a stop read as the wrong kind', () => {
    const misread = draft({ stops: stopsOf(['delivery', 'delivery']) });
    expect(worthReadingAgain(checkDraft(misread))).toBe(true);
  });

  it('does, when something is missing and something else is wrong', () => {
    const both = draft({
      totalRateCents: null,
      charges: [],
      stops: [{ ...draft().stops[0]!, state: 'TEXAS' }, draft().stops[1]!],
    });
    expect(worthReadingAgain(checkDraft(both))).toBe(true);
  });
});

describe('a date printed with no time', () => {
  it('is kept as the whole of that day, not dropped', () => {
    expect(wholeDayWindow('2026-12-22', null)).toEqual({ apptStart: '2026-12-22T00:00', apptEnd: '2026-12-22T23:59' });
  });

  it('takes a "deliver by" date with no start as that day', () => {
    expect(wholeDayWindow(null, '2026-12-22')).toEqual({ apptStart: '2026-12-22T00:00', apptEnd: '2026-12-22T23:59' });
  });

  it('leaves real times alone', () => {
    expect(wholeDayWindow('2026-12-22T08:00', '2026-12-22T10:00')).toEqual({
      apptStart: '2026-12-22T08:00',
      apptEnd: '2026-12-22T10:00',
    });
    expect(wholeDayWindow('2026-12-22T08:00', null)).toEqual({ apptStart: '2026-12-22T08:00', apptEnd: null });
    expect(wholeDayWindow(null, null)).toEqual({ apptStart: null, apptEnd: null });
  });

  it('knows a whole day when it sees one', () => {
    expect(isWholeDay('2026-12-22T00:00', '2026-12-22T23:59')).toBe(true);
    expect(isWholeDay('2026-12-22T08:00', '2026-12-22T23:59')).toBe(false);
    expect(isWholeDay('2026-12-22T00:00', null)).toBe(false);
  });
});
