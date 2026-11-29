import type { DriverLoad, OutboxItem } from '@/domain/driver';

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
const DB_VERSION = 1;
const LOADS = 'loads';
const OUTBOX = 'outbox';

/** The key the snapshot of loads is kept under; there is only ever one. */
const SNAPSHOT = 'snapshot';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LOADS)) db.createObjectStore(LOADS);
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: 'id' });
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
