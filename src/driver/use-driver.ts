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
  startCapture: (kind: PhotoKind, loadId: string, stopId: string | null) => Promise<void>;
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

  const push = useCallback(async () => {
    setWorking(true);
    try {
      const result = await sync(companyId);
      if (result.ok) setLoads(result.loads);
      setOutbox(await readOutbox());
    } finally {
      setWorking(false);
    }
  }, [companyId]);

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
      setCapture(drafts.find((draft) => !draft.ready) ?? null);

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
    setCapture(next);
    if (next === null) return;
    try {
      await writeCapture(next);
    } catch {
      setStoreBroke(true);
    }
  }, []);

  const startCapture = useCallback(
    async (kind: PhotoKind, loadId: string, stopId: string | null) => {
      if (capture !== null) await dropCapture(capture.id);

      await keep({
        id: crypto.randomUUID(),
        loadId,
        stopId,
        kind,
        pages: [],
        startedAt: new Date().toISOString(),
        ready: false,
      });
    },
    [capture, keep],
  );

  const addPage = useCallback(
    async (page: Page) => {
      if (capture === null) return;
      await keep({ ...capture, pages: [...capture.pages, page] });
    },
    [capture, keep],
  );

  const removePage = useCallback(
    async (at: number) => {
      if (capture === null) return;
      await keep({ ...capture, pages: capture.pages.filter((_, index) => index !== at) });
    },
    [capture, keep],
  );

  const discardCapture = useCallback(async () => {
    if (capture === null) return;
    await dropCapture(capture.id);
    setCapture(null);
  }, [capture]);

  const sendCapture = useCallback(async () => {
    if (capture === null || capture.pages.length === 0) return;

    await keep({ ...capture, ready: true });
    setCapture(null);
    await push();
  }, [capture, keep, push]);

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
