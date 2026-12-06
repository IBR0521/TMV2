import type { DriverLoad, OutboxItem } from '@/domain/driver';
import type { ComplianceKind } from '@/domain/fleet';
import type { PhotoKind } from '@/domain/photo';
import type { Page } from '@/domain/pdf';

/**
 * The phone's own copy, in IndexedDB.
 *
 * Written by hand rather than with a library: it is two object stores and five
 * operations, and a dependency here would be a dependency in the one place
 * where a broken build means a driver standing at a dock with nothing on their
 * screen.
 *
 * Everything is written before anything is sent. A tap exists on the phone the
 * moment a thumb leaves the glass, which is what lets the app be closed, the
 * signal be gone, and the battery die, without losing what somebody did.
 */
const DB_NAME = 'truckmates-driver';
const DB_VERSION = 2;
const LOADS = 'loads';
const OUTBOX = 'outbox';
const CAPTURES = 'captures';

/** The key the snapshot of loads is kept under; there is only ever one. */
const SNAPSHOT = 'snapshot';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LOADS)) db.createObjectStore(LOADS);
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: 'id' });
      // Phase 4b. Photographs wait here — bytes and all — until they are
      // uploaded, which is what lets a driver photograph a POD in a yard with
      // no signal and walk away.
      if (!db.objectStoreNames.contains(CAPTURES)) {
        db.createObjectStore(CAPTURES, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB would not open'));
  });
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB refused'));
  });
}

/**
 * Whether this browser will keep anything at all.
 *
 * Private browsing and a few locked-down phones refuse IndexedDB outright.
 * Saying so is better than a driver tapping all day into nothing, so the hook
 * asks this and the screen warns.
 */
export function storageWorks(): boolean {
  return typeof indexedDB !== 'undefined';
}

export async function readLoads(): Promise<DriverLoad[] | null> {
  if (!storageWorks()) return null;
  const db = await open();
  try {
    const value = await done<DriverLoad[] | undefined>(
      db.transaction(LOADS, 'readonly').objectStore(LOADS).get(SNAPSHOT),
    );
    return value ?? null;
  } finally {
    db.close();
  }
}

export async function writeLoads(loads: DriverLoad[]): Promise<void> {
  if (!storageWorks()) return;
  const db = await open();
  try {
    await done(db.transaction(LOADS, 'readwrite').objectStore(LOADS).put(loads, SNAPSHOT));
  } finally {
    db.close();
  }
}

export async function readOutbox(): Promise<OutboxItem[]> {
  if (!storageWorks()) return [];
  const db = await open();
  try {
    const items = await done<OutboxItem[]>(
      db.transaction(OUTBOX, 'readonly').objectStore(OUTBOX).getAll(),
    );
    return items;
  } finally {
    db.close();
  }
}

/** One tap. Written before anything is sent, which is the whole point. */
export async function addToOutbox(item: OutboxItem): Promise<void> {
  if (!storageWorks()) return;
  const db = await open();
  try {
    await done(db.transaction(OUTBOX, 'readwrite').objectStore(OUTBOX).put(item));
  } finally {
    db.close();
  }
}

/** Taken out only once the server has it. */
export async function dropFromOutbox(ids: readonly string[]): Promise<void> {
  if (!storageWorks() || ids.length === 0) return;
  const db = await open();
  try {
    const store = db.transaction(OUTBOX, 'readwrite').objectStore(OUTBOX);
    await Promise.all(ids.map((id) => done(store.delete(id))));
  } finally {
    db.close();
  }
}

/** Taken by the office, but not yet on its copy of the load. */
export async function markSent(ids: readonly string[], at: string): Promise<void> {
  if (!storageWorks() || ids.length === 0) return;
  const db = await open();
  try {
    const store = db.transaction(OUTBOX, 'readwrite').objectStore(OUTBOX);
    for (const id of ids) {
      const item = await done<OutboxItem | undefined>(store.get(id));
      if (item !== undefined) await done(store.put({ ...item, sentAt: at }));
    }
  } finally {
    db.close();
  }
}

/** A send that failed. The count is what tells the driver an item is stuck. */
export async function countAttempt(ids: readonly string[]): Promise<void> {
  if (!storageWorks() || ids.length === 0) return;
  const db = await open();
  try {
    const store = db.transaction(OUTBOX, 'readwrite').objectStore(OUTBOX);
    for (const id of ids) {
      const item = await done<OutboxItem | undefined>(store.get(id));
      if (item !== undefined) await done(store.put({ ...item, attempts: item.attempts + 1 }));
    }
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Photographs waiting to go
// ---------------------------------------------------------------------------
/**
 * A document the driver has photographed, with its pages, until it is up.
 *
 * The pages are kept as bytes rather than as a built PDF: the driver can still
 * drop a page or add another one while it waits, and the PDF is made at the
 * moment of upload from whatever pages are there then.
 */
export type Capture = {
  id: string;
  /** Null for the driver's own paperwork, which belongs to no load. */
  loadId: string | null;
  stopId: string | null;
  /** A kind of freight paperwork, or a kind of the driver's own. */
  kind: PhotoKind | ComplianceKind;
  /** Whose paperwork this is. */
  subject: 'load' | 'me';
  pages: Page[];
  /** The phone's clock, when the first page was taken. */
  startedAt: string;
  /**
   * False while the driver is still adding pages. Nothing is uploaded until
   * they say it is finished — half a bill of lading is worse than none,
   * because it looks like a whole one.
   */
  ready: boolean;
};

export async function readCaptures(): Promise<Capture[]> {
  if (!storageWorks()) return [];
  const db = await open();
  try {
    return await done<Capture[]>(db.transaction(CAPTURES, 'readonly').objectStore(CAPTURES).getAll());
  } finally {
    db.close();
  }
}

export async function writeCapture(capture: Capture): Promise<void> {
  if (!storageWorks()) return;
  const db = await open();
  try {
    await done(db.transaction(CAPTURES, 'readwrite').objectStore(CAPTURES).put(capture));
  } finally {
    db.close();
  }
}

/** Taken out once the file is in storage and the fact is in the outbox. */
export async function dropCapture(id: string): Promise<void> {
  if (!storageWorks()) return;
  const db = await open();
  try {
    await done(db.transaction(CAPTURES, 'readwrite').objectStore(CAPTURES).delete(id));
  } finally {
    db.close();
  }
}
