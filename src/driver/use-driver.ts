'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  factFor,
  syncBadge,
  withFact,
  type DriverLoad,
  type FactKind,
  type OutboxItem,
} from '@/domain/driver';
import type { Page } from '@/domain/pdf';
import type { ComplianceKind } from '@/domain/fleet';
import type { PhotoKind } from '@/domain/photo';
import {
  addToOutbox,
  dropCapture,
  readCaptures,
  readLoads,
  readOutbox,
  storageWorks,
  writeCapture,
  writeLoads,
  type Capture,
} from './store';
import { watchWhereIAm } from './position';
import { sync } from './sync';

/**
 * Everything the driver screens need, in one hook.
 *
 * The order of things matters here and is the whole design:
 *
 *   1. A tap is written to IndexedDB before anything else happens.
 *   2. The screen is updated from the tap immediately, whatever the signal is
 *      doing, because a button that appears to do nothing gets pressed again.
 *   3. Sending is attempted, and if it fails nothing is lost.
 *
 * The phone's own copy is preferred over what the server rendered. The server
 * render is the first paint and the seed for a brand new phone; after that the
 * snapshot in IndexedDB is what was true at the last sync, which is never
 * older than a page that came out of the service worker's cache.
 */
export type Driver = {
  loads: DriverLoad[];
  outbox: OutboxItem[];
  sync: { offline: boolean; waiting: number };
  /** False when the browser refuses to store anything: private mode, mostly. */
  canStore: boolean;
  /** Record a tap. Returns once it is safely on the phone. */
  record: (kind: FactKind, loadId: string, stopId: string | null) => Promise<void>;
  /** Send what is waiting and take back the latest. */
  push: () => Promise<void>;
  working: boolean;

  /** The document being photographed, if one is. */
  capture: Capture | null;
  /** Start a new one, throwing away any half-finished draft. */
  startCapture: (
    kind: PhotoKind | ComplianceKind,
    subject: 'load' | 'me',
    loadId: string | null,
    stopId: string | null,
  ) => Promise<void>;
  addPage: (page: Page) => Promise<void>;
  removePage: (at: number) => Promise<void>;
  /** Finished: upload it and record it. */
  sendCapture: () => Promise<void>;
  discardCapture: () => Promise<void>;
};

/**
 * Whether there is signal, read the way React wants an outside value read.
 *
 * The server has no idea, so it says yes: a page rendered on the server has
 * just been fetched over the network, which is as online as it gets.
 */
function subscribeToSignal(changed: () => void): () => void {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

export function useDriver(initial: DriverLoad[], companyId: string): Driver {
  const [loads, setLoads] = useState<DriverLoad[]>(initial);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [working, setWorking] = useState(false);
  const [storeBroke, setStoreBroke] = useState(false);
  const [capture, setCapture] = useState<Capture | null>(null);

  // Taking a photograph starts a capture and adds a page to it in one go, and
  // the second half must see what the first half just did. React state does
  // not update until the next render, so the current capture is kept here as
  // well and every one of these callbacks reads it from here.
  const held = useRef<Capture | null>(null);

  // Read after the page is live, not while rendering: on the server there is
  // no IndexedDB at all, and a warning that this phone will not keep anything
  // must not flash up on every driver's screen before the answer is known.
  const canStore =
    useSyncExternalStore(
      () => () => {},
      storageWorks,
      () => true,
    ) && !storeBroke;

  const online = useSyncExternalStore(
    subscribeToSignal,
    () => navigator.onLine,
    () => true,
  );

  /**
   * One failed send must not leave a driver waiting for the next poll.
   *
   * Signal coming back is a moment, not a state: a phone can fire the online
   * event while the radio is still settling, and that first send fails. So a
   * failure schedules another try soon rather than falling through to the
   * five-minute backstop, and only one retry is ever pending.
   */
  const retry = useRef<number | null>(null);

  const push = useCallback(async () => {
    setWorking(true);
    try {
      const result = await sync(companyId);
      if (result.ok) setLoads(result.loads);

      const waiting = await readOutbox();
      setOutbox(waiting);

      const stillToSend = waiting.some((item) => item.sentAt === undefined);

      if (!result.ok && stillToSend && retry.current === null) {
        retry.current = window.setTimeout(() => {
          retry.current = null;
          if (navigator.onLine) void push();
        }, 5_000);
      }
    } finally {
      setWorking(false);
    }
  }, [companyId]);

  useEffect(
    () => () => {
      if (retry.current !== null) window.clearTimeout(retry.current);
    },
    [],
  );

  // What the phone already knows, then whatever the office has now.
  useEffect(() => {
    let alive = true;

    void (async () => {
      const [stored, pending] = await Promise.all([readLoads(), readOutbox()]);
      if (!alive) return;

      if (stored !== null) setLoads(stored);
      else void writeLoads(initial);
      setOutbox(pending);

      // A capture the driver was part way through when the app was closed.
      const drafts = await readCaptures();
      const draft = drafts.find((entry) => !entry.ready) ?? null;
      held.current = draft;
      setCapture(draft);

      if (typeof navigator !== 'undefined' && navigator.onLine) await push();
    })();

    return () => {
      alive = false;
    };
    // Deliberately once, on mount: `initial` is the first paint, not a feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signal coming back is the moment to send, on a phone that has no
  // background sync to rely on (iPhone Safari has none at all). Only on the
  // change, because the mount effect above has already synced once.
  const hadSignal = useRef(true);

  useEffect(() => {
    if (online && !hadSignal.current) void push();
    hadSignal.current = online;
  }, [online, push]);

  /**
   * Telling the office where the truck is.
   *
   * In the installed Android app this keeps running with the screen off and
   * is what lets a stop record its own arrival. In a browser it only runs
   * while the page is showing, which the specification insists on — partial,
   * and worth having anyway, because a driver at a dock has the app open to
   * photograph paperwork.
   *
   * When the server says a geofence noticed something, ask for the loads
   * again rather than guessing: the stop that just closed itself is the one
   * on the screen.
   *
   * Started once and left alone. The first version listed push in its
   * dependencies, which looks right and was a loop: a fix arrives, the
   * callback asks for the loads, that changes state, push gets a new
   * identity, the effect tears the watcher down and builds another. The
   * phone's log showed four foreground services started inside one second,
   * each one removing the watcher the last had just made.
   *
   * So the callback lives in a ref and the effect depends on nothing. The ref
   * is always the current push; the watcher never needs to know it changed.
   */
  const noticed = useRef(push);
  useEffect(() => {
    noticed.current = push;
  }, [push]);

  useEffect(() => {
    let watching: { stop: () => void } | null = null;
    let gone = false;

    void watchWhereIAm(() => {
      void noticed.current();
    }).then((started) => {
      if (gone) started.stop();
      else watching = started;
    });

    return () => {
      gone = true;
      watching?.stop();
    };
  }, []);

  /**
   * Asking again when the app comes back in front, and occasionally while it
   * is there.
   *
   * Phase 4b polled every half minute, because nothing else could tell a
   * phone its POD was no good. Phase 4c has notifications, so this is a
   * backstop and not the mechanism: it catches a phone whose driver never
   * turned alerts on, or whose browser cannot do them at all.
   *
   * Coming back in front is the useful half — a driver who pockets the phone
   * at a dock and takes it out again gets the latest immediately. Only in
   * front: a phone in a pocket polls nothing and spends no battery.
   */
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void push();
    };

    const every = window.setInterval(ask, 5 * 60_000);
    document.addEventListener('visibilitychange', ask);

    return () => {
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [push]);

  const record = useCallback(
    async (kind: FactKind, loadId: string, stopId: string | null) => {
      const item = factFor({
        id: crypto.randomUUID(),
        kind,
        loadId,
        stopId,
        // The phone's clock. It is the only clock that knows when the driver
        // was actually standing at the dock.
        at: new Date().toISOString(),
      });

      // The tap is shown either way — it did happen — but a phone that could
      // not write it down says so, instead of a badge counting items that will
      // be gone the moment the app is closed.
      try {
        await addToOutbox(item);
      } catch {
        setStoreBroke(true);
      }

      setOutbox((current) => [...current, item]);

      if (navigator.onLine) await push();
    },
    [push],
  );

  /**
   * Every change to a capture is written to the phone before it is shown.
   * A driver who photographs four pages and then has the app killed by iOS
   * should find four pages waiting, not start again.
   */
  const keep = useCallback(async (next: Capture | null) => {
    held.current = next;
    setCapture(next);
    if (next === null) return;
    try {
      await writeCapture(next);
    } catch {
      setStoreBroke(true);
    }
  }, []);

  const startCapture = useCallback(
    async (
      kind: PhotoKind | ComplianceKind,
      subject: 'load' | 'me',
      loadId: string | null,
      stopId: string | null,
    ) => {
      const current = held.current;
      if (current !== null) await dropCapture(current.id);

      await keep({
        id: crypto.randomUUID(),
        loadId,
        stopId,
        kind,
        subject,
        pages: [],
        startedAt: new Date().toISOString(),
        ready: false,
      });
    },
    [keep],
  );

  const addPage = useCallback(
    async (page: Page) => {
      const current = held.current;
      if (current === null) return;
      await keep({ ...current, pages: [...current.pages, page] });
    },
    [keep],
  );

  const removePage = useCallback(
    async (at: number) => {
      const current = held.current;
      if (current === null) return;
      await keep({ ...current, pages: current.pages.filter((_, index) => index !== at) });
    },
    [keep],
  );

  const discardCapture = useCallback(async () => {
    const current = held.current;
    if (current === null) return;
    await dropCapture(current.id);
    held.current = null;
    setCapture(null);
  }, []);

  const sendCapture = useCallback(async () => {
    const current = held.current;
    if (current === null || current.pages.length === 0) return;

    await keep({ ...current, ready: true });
    held.current = null;
    setCapture(null);
    await push();
  }, [keep, push]);

  // The taps that have not been sent, shown as though they had been.
  const shown = loads.map((load) =>
    outbox.reduce((carried, item) => withFact(carried, item), load),
  );

  return {
    loads: shown,
    outbox,
    sync: syncBadge({ online, outbox }),
    canStore,
    record,
    push,
    working,
    capture,
    startCapture,
    addPage,
    removePage,
    sendCapture,
    discardCapture,
  };
}
