import { describe, expect, it } from 'vitest';
import {
  appointmentWords,
  currentLoad,
  delivered,
  paperworkLoads,
  factFor,
  inOrder,
  nextStop,
  stopAction,
  stillShows,
  stopCaption,
  stuck,
  syncBadge,
  upcoming,
  withFact,
  type DriverLoad,
  type DriverStop,
} from '@/domain/driver';

/**
 * These run on a phone in a yard with no signal, so every one of them is
 * tested the way the phone will use them: from what is already on the device,
 * with the time handed in.
 */
function stop(over: Partial<DriverStop> = {}): DriverStop {
  return {
    id: 'stop-1',
    seq: 1,
    type: 'pickup',
    facilityName: 'Memphis Rail Yard',
    address: '2345 Channel Avenue, Memphis, TN 38113',
    apptStart: '2026-11-29T08:00',
    apptEnd: '2026-11-29T10:00',
    timezone: 'America/Chicago',
    reference: 'PO 44182',
    notes: null,
    arrivedAt: null,
    departedAt: null,
    ...over,
  };
}

function load(over: Partial<DriverLoad> = {}): DriverLoad {
  return {
    id: 'load-1',
    loadNumber: '1041',
    status: 'dispatched',
    stops: [
      stop(),
      stop({
        id: 'stop-2',
        seq: 2,
        type: 'delivery',
        facilityName: 'Atlanta Crossdock',
        apptStart: '2026-11-30T13:00',
        apptEnd: '2026-11-30T15:00',
        timezone: 'America/New_York',
        reference: null,
      }),
    ],
    retakes: [],
    ...over,
  };
}

describe('which load the driver is on', () => {
  it('is the one being driven, not the one merely dispatched', () => {
    const driving = load({ id: 'driving', status: 'in_transit' });
    const waiting = load({ id: 'waiting', status: 'dispatched' });

    expect(currentLoad([waiting, driving])?.id).toBe('driving');
  });

  it('is the earliest appointment among equals', () => {
    const later = load({ id: 'later' });
    const sooner = load({
      id: 'sooner',
      stops: [stop({ apptStart: '2026-11-29T06:00' })],
    });

    expect(currentLoad([later, sooner])?.id).toBe('sooner');
  });

  // A load nobody has given a time for should not push aside one due in an hour.
  it('puts a load with no appointment last', () => {
    const timed = load({ id: 'timed' });
    const untimed = load({ id: 'untimed', stops: [stop({ apptStart: null, apptEnd: null })] });

    expect(currentLoad([untimed, timed])?.id).toBe('timed');
  });

  it('ignores delivered loads, and says so when there are none left', () => {
    expect(currentLoad([load({ status: 'delivered' })])).toBeNull();
    expect(currentLoad([])).toBeNull();
  });

  it('lists the rest underneath', () => {
    const first = load({ id: 'first', status: 'in_transit' });
    const second = load({ id: 'second' });
    const done = load({ id: 'done', status: 'delivered' });

    expect(upcoming([first, second, done]).map((entry) => entry.id)).toEqual(['second']);
  });
});

describe('which stop', () => {
  it('is the first one not left yet', () => {
    expect(nextStop(load())?.id).toBe('stop-1');

    const left = load({
      stops: [stop({ arrivedAt: '2026-11-29T08:10', departedAt: '2026-11-29T09:30' }), stop({ id: 'stop-2', seq: 2 })],
    });
    expect(nextStop(left)?.id).toBe('stop-2');
  });

  it('is nothing once the last one has been left', () => {
    const done = load({
      stops: [stop({ arrivedAt: '2026-11-29T08:10', departedAt: '2026-11-29T09:30' })],
    });

    expect(nextStop(done)).toBeNull();
  });

  it('goes in seq order whatever order the rows arrive in', () => {
    const shuffled = load({ stops: [stop({ id: 'stop-2', seq: 2 }), stop({ id: 'stop-1', seq: 1 })] });
    expect(nextStop(shuffled)?.id).toBe('stop-1');
  });

  it('says where in the run it is', () => {
    const at = load();
    expect(stopCaption(at, nextStop(at))).toBe('Stop 1 of 2 · Pickup');
    expect(stopCaption(at, at.stops[1]!)).toBe('Stop 2 of 2 · Delivery');
    expect(stopCaption(at, null)).toBe('Every stop done');
  });
});

describe('the one big button', () => {
  it('asks to arrive, then to leave, in the driver’s own words', () => {
    expect(stopAction(stop())).toEqual({ kind: 'arrive', label: "I've arrived" });
    expect(stopAction(stop({ arrivedAt: '2026-11-29T08:10' }))).toEqual({
      kind: 'depart',
      label: 'Loaded and leaving',
    });
    expect(
      stopAction(stop({ type: 'delivery', arrivedAt: '2026-11-29T08:10' })).label,
    ).toBe('Unloaded and leaving');
  });

  it('offers nothing once the stop is done', () => {
    expect(
      stopAction(stop({ arrivedAt: '2026-11-29T08:10', departedAt: '2026-11-29T09:30' })).kind,
    ).toBe('none');
    expect(stopAction(null).kind).toBe('none');
  });
});

describe('a tap with no signal', () => {
  const tap = factFor({
    id: 'fact-1',
    kind: 'arrived',
    loadId: 'load-1',
    stopId: 'stop-1',
    at: '2026-11-29T08:12',
  });

  // Without this the screen does nothing until the signal returns, which is
  // exactly when a driver taps it again.
  it('shows on the screen before it has been sent', () => {
    const after = withFact(load(), tap);

    expect(after.stops[0]?.arrivedAt).toBe('2026-11-29T08:12');
    expect(stopAction(nextStop(after)).kind).toBe('depart');
  });

  it('does not move a stamp that is already there', () => {
    const already = load({ stops: [stop({ arrivedAt: '2026-11-29T07:00' }), stop({ id: 'stop-2', seq: 2 })] });

    expect(withFact(already, tap).stops[0]?.arrivedAt).toBe('2026-11-29T07:00');
  });

  it('touches nothing on another load', () => {
    const other = load({ id: 'load-2' });
    expect(withFact(other, tap)).toEqual(other);
  });

  it('changes nothing else about the load, because nothing else is the driver’s', () => {
    const before = load();
    const after = withFact(before, tap);

    expect(after.status).toBe(before.status);
    expect(after.loadNumber).toBe(before.loadNumber);
    expect(after.stops[1]).toEqual(before.stops[1]);
  });

  it('is sent oldest first', () => {
    const second = factFor({
      id: 'fact-2',
      kind: 'departed',
      loadId: 'load-1',
      stopId: 'stop-1',
      at: '2026-11-29T09:30',
    });

    expect(inOrder([second, tap]).map((item) => item.id)).toEqual(['fact-1', 'fact-2']);
  });
});

describe('the sync badge', () => {
  it('says nothing when there is nothing to say', () => {
    expect(syncBadge({ online: true, outbox: [] })).toEqual({ offline: false, waiting: 0 });
  });

  it('counts what is waiting, offline or not', () => {
    const item = factFor({
      id: 'fact-1',
      kind: 'arrived',
      loadId: 'load-1',
      stopId: 'stop-1',
      at: '2026-11-29T08:12',
    });

    expect(syncBadge({ online: false, outbox: [item] })).toEqual({ offline: true, waiting: 1 });
    expect(syncBadge({ online: true, outbox: [item] }).offline).toBe(false);
  });

  it('knows an item that will never go', () => {
    const tried = { ...factFor({ id: 'f', kind: 'arrived', loadId: 'l', stopId: 's', at: 'x' }), attempts: 10 };

    expect(stuck([tried])).toHaveLength(1);
    expect(stuck([{ ...tried, attempts: 9 }])).toHaveLength(0);
  });
});

describe('the appointment, in the dock’s own time', () => {
  // 29 November 2026, 21:00 UTC — which is already the 29th in Memphis and in
  // Atlanta, and the phone's own zone does not come into it.
  const now = new Date('2026-11-29T21:00:00Z');

  it('says today and tomorrow', () => {
    expect(appointmentWords(stop(), now)).toBe('Today 08:00–10:00');
    expect(
      appointmentWords(stop({ apptStart: '2026-11-30T13:00', apptEnd: '2026-11-30T15:00' }), now),
    ).toBe('Tomorrow 13:00–15:00');
  });

  it('says "any time" for a date the paper gave without a time', () => {
    expect(
      appointmentWords(stop({ apptStart: '2026-11-30T00:00', apptEnd: '2026-11-30T23:59' }), now),
    ).toBe('Tomorrow, any time');
  });

  it('names the day when it is further off', () => {
    expect(
      appointmentWords(stop({ apptStart: '2026-12-03T07:00', apptEnd: null }), now),
    ).toContain('Dec 3');
  });

  it('says so when there is no appointment', () => {
    expect(appointmentWords(stop({ apptStart: null, apptEnd: null }), now)).toBe('No appointment given');
  });

  it('gives a deadline alone as the time to be there by', () => {
    expect(appointmentWords(stop({ apptStart: null }), now)).toBe('By Today 10:00');
  });

  it('gives one time when the document gave one', () => {
    expect(appointmentWords(stop({ apptEnd: null }), now)).toBe('Today 08:00');
  });
});

describe('an appointment that is not a wall clock', () => {
  // The stops come out of the database as instants and the service converts
  // them. If one ever arrives unconverted, the driver should still see their
  // stop rather than a screen that will not render.
  it('says there is none rather than throwing', () => {
    const now = new Date('2026-11-29T21:00:00Z');

    expect(appointmentWords(stop({ apptStart: '2026-12-01T14:00:00+00:00' }), now)).toBe(
      'No appointment given',
    );
    expect(appointmentWords(stop({ apptStart: 'soon' }), now)).toBe('No appointment given');
  });
});

describe('a fact that has been sent but not applied yet', () => {
  const tap = factFor({
    id: 'fact-1',
    kind: 'arrived',
    loadId: 'load-1',
    stopId: 'stop-1',
    at: '2026-11-29T08:12',
  });

  // The worker applies a fact a moment after it arrives. A tap that vanishes
  // off the screen in between is a tap the driver makes again.
  it('is still shown while the office’s copy does not have it', () => {
    expect(stillShows([load()], { ...tap, sentAt: '2026-11-29T08:13' })).toBe(true);
  });

  it('is forgotten once the office’s copy has it', () => {
    const applied = load({
      stops: [stop({ arrivedAt: '2026-11-29T08:12' }), stop({ id: 'stop-2', seq: 2 })],
    });

    expect(stillShows([applied], tap)).toBe(false);
  });

  it('is not counted on the badge once it has been sent', () => {
    expect(syncBadge({ online: true, outbox: [tap] }).waiting).toBe(1);
    expect(syncBadge({ online: true, outbox: [{ ...tap, sentAt: 'now' }] }).waiting).toBe(0);
  });

  // Nothing on the driver's screen depends on what becomes of a photograph.
  it('forgets a photograph as soon as the office has it', () => {
    const photo = factFor({
      id: 'fact-2',
      kind: 'document_captured',
      loadId: 'load-1',
      stopId: 'stop-1',
      at: '2026-11-29T09:00',
    });

    expect(stillShows([load()], photo)).toBe(false);
  });
});

describe('a delivered load, for its paperwork', () => {
  // Found by the owner, 22 December 2026: the last Departed made the load
  // vanish from the phone, and with it the only place to send its POD.
  const now = new Date('2026-12-22T18:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

  it('stays while its POD is missing', () => {
    const done = load({ id: 'done', status: 'delivered', deliveredAt: hoursAgo(72), podIn: false });
    expect(delivered([done], now).map((one) => one.id)).toEqual(['done']);
  });

  it('stays a day after the POD is in, for the BOL and receipts, then goes', () => {
    const today = load({ id: 'today', status: 'delivered', deliveredAt: hoursAgo(5), podIn: true });
    const older = load({ id: 'older', status: 'delivered', deliveredAt: hoursAgo(30), podIn: true });
    expect(delivered([today, older], now).map((one) => one.id)).toEqual(['today']);
  });

  it('stays while a photograph has been sent back, POD or not', () => {
    const sentBack = load({
      id: 'retake',
      status: 'delivered',
      deliveredAt: hoursAgo(48),
      podIn: true,
      retakes: [{ documentId: 'd1', kind: 'bol', words: 'Too blurred to read.' }],
    });
    expect(delivered([sentBack], now)).toHaveLength(1);
  });

  it('goes after fourteen days, POD or not', () => {
    const stale = load({ id: 'stale', status: 'delivered', deliveredAt: hoursAgo(15 * 24), podIn: false });
    expect(delivered([stale], now)).toEqual([]);
  });

  it('is kept when a phone holds it from before the delivery time was sent', () => {
    expect(delivered([load({ status: 'delivered' })], now)).toHaveLength(1);
  });

  it('comes after the load being run, newest delivery first', () => {
    const running = load({ id: 'running', status: 'in_transit' });
    const first = load({ id: 'first', status: 'delivered', deliveredAt: hoursAgo(50), podIn: false });
    const second = load({ id: 'second', status: 'delivered', deliveredAt: hoursAgo(2), podIn: false });
    expect(paperworkLoads([first, running, second], now).map((one) => one.id)).toEqual([
      'running',
      'second',
      'first',
    ]);
    // And it is still not "the load you are on".
    expect(currentLoad([first, second])).toBeNull();
  });
});
